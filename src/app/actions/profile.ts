"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { AiError, providerFromSettings } from "@/lib/ai";
import { assertAllowed, embedModelAllowed } from "@/lib/ai/policy";
import { assertSafeBaseUrl } from "@/lib/ai/safe-url";
import { ping } from "@/lib/ai/tasks";
import { requireRole } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { createToken, SCOPES, type Scope } from "@/lib/tokens";
import type { ActionState } from "./opportunity";

const AiForm = z.object({
  provider: z.enum(["WORKSPACES_LLM", "OPENAI_COMPATIBLE", "ANTHROPIC"]),
  baseUrl: z.string().trim().max(500).optional().transform((v) => v || null),
  model: z.string().trim().max(200).optional().transform((v) => v ?? ""),
  fastModel: z.string().trim().max(200).optional().transform((v) => v || null),
  apiKey: z.string().trim().max(4000).optional().transform((v) => v || null),
  embedKey: z.string().trim().max(4000).optional().transform((v) => v || null),
  embedModel: z.string().trim().max(100).optional().transform((v) => v || null),
});

/** Saves the user's own AI provider. The key is stored encrypted and never shown again (last 4 only). */
export async function saveAiSettings(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole("VIEWER");
  const p = AiForm.safeParse(Object.fromEntries(fd));
  if (!p.success) return { error: p.error.issues[0].message };
  const v = p.data;
  if (!v.model) return { error: v.provider === "WORKSPACES_LLM" ? "Pick the model your key was provisioned for" : "Enter a model name" };
  try {
    assertAllowed(v.provider === "WORKSPACES_LLM" ? "workspaces" : v.provider === "ANTHROPIC" ? "anthropic" : "openai-compatible", v.model);
    if (v.fastModel) assertAllowed(v.provider === "WORKSPACES_LLM" ? "workspaces" : v.provider === "ANTHROPIC" ? "anthropic" : "openai-compatible", v.fastModel);
  } catch (e) {
    return { error: (e as Error).message };
  }
  if (v.embedModel && !embedModelAllowed(v.embedModel)) return { error: `The embedding model "${v.embedModel}" isn't approved here` };
  let baseUrl: string | null = null;
  if (v.provider === "OPENAI_COMPATIBLE") {
    if (!v.baseUrl) return { error: "Enter the endpoint URL (for example https://api.openai.com/v1)" };
    try { baseUrl = await assertSafeBaseUrl(v.baseUrl); } catch (e) { return { error: (e as Error).message }; }
  }
  const existing = await db.aiSettings.findUnique({ where: { userId: user.id } });
  // A blank key field keeps the saved key, unless the provider changed.
  const keepKey = !v.apiKey && existing && existing.provider === v.provider;
  const apiKey = v.apiKey ?? (keepKey ? existing!.apiKeyCipher : null);
  if (v.provider !== "OPENAI_COMPATIBLE" && !apiKey) return { error: "Enter your API key" };
  const embedKey = v.embedKey ?? existing?.embedKeyCipher ?? null;
  const data = {
    provider: v.provider, baseUrl, model: v.model, fastModel: v.provider === "WORKSPACES_LLM" ? null : v.fastModel,
    apiKeyCipher: apiKey, apiKeyLast4: apiKey ? apiKey.slice(-4) : null, verifiedAt: null,
    embedKeyCipher: embedKey, embedKeyLast4: embedKey ? embedKey.slice(-4) : null, embedModel: embedKey ? (v.embedModel ?? existing?.embedModel ?? "text-embedding-005") : null,
  };
  await db.aiSettings.upsert({ where: { userId: user.id }, create: { userId: user.id, ...data }, update: data });
  await audit({ actorId: user.id, action: "ai.settings", entityType: "User", entityId: user.id, summary: `Set AI provider to ${{ WORKSPACES_LLM: "N&T Workspaces", ANTHROPIC: "Anthropic", OPENAI_COMPATIBLE: "OpenAI-compatible" }[v.provider]}${v.embedKey ? " and an embeddings key" : ""}` });
  revalidatePath("/profile");
  return { ok: true, message: "Saved. Press Test to check it works." };
}

export async function testAiSettings(): Promise<ActionState> {
  const user = await requireRole("VIEWER");
  if (!rateLimit(`aiping:${user.id}`, 5, 60_000)) return { error: "Wait a minute before testing again" };
  const s = await db.aiSettings.findUnique({ where: { userId: user.id } });
  if (!s) return { error: "Save your settings first" };
  try {
    const baseUrl = s.provider === "OPENAI_COMPATIBLE" && s.baseUrl ? await assertSafeBaseUrl(s.baseUrl) : null;
    await ping(providerFromSettings({ ...s, baseUrl, apiKey: s.apiKeyCipher }));
    await db.aiSettings.update({ where: { userId: user.id }, data: { verifiedAt: new Date() } });
    revalidatePath("/profile");
    return { ok: true, message: "It works" };
  } catch (e) {
    return { error: e instanceof AiError || e instanceof Error ? `The model didn't answer: ${e.message.slice(0, 200)}` : "The model didn't answer" };
  }
}

export async function removeAiSettings() {
  const user = await requireRole("VIEWER");
  await db.aiSettings.deleteMany({ where: { userId: user.id } });
  await audit({ actorId: user.id, action: "ai.settings.remove", entityType: "User", entityId: user.id, summary: "Removed own AI settings and key" });
  revalidatePath("/profile");
}

/** Personal access token for the browser extension or scripts. Shown once. */
export async function createAccessToken(_: ActionState, fd: FormData): Promise<ActionState & { token?: string }> {
  const user = await requireRole("EDITOR");
  if (!rateLimit(`pat:${user.id}`, 10, 3_600_000)) return { error: "Too many tokens created. Try again later." };
  const name = z.string().trim().min(1, "Name the token").max(80).safeParse(fd.get("name"));
  if (!name.success) return { error: name.error.issues[0].message };
  const days = z.coerce.number().int().min(1).max(365).catch(90).parse(fd.get("days"));
  const token = await createToken(user.id, name.data, [...SCOPES] as Scope[], days);
  await audit({ actorId: user.id, action: "token.create", entityType: "User", entityId: user.id, summary: `Created access token "${name.data}" (${days} days)` });
  revalidatePath("/profile");
  return { ok: true, token };
}

export async function revokeAccessToken(id: string) {
  const user = await requireRole("VIEWER");
  const t = await db.apiToken.findFirst({ where: { id, userId: user.id } });
  if (!t) return;
  await db.apiToken.update({ where: { id }, data: { revokedAt: new Date() } });
  await audit({ actorId: user.id, action: "token.revoke", entityType: "User", entityId: user.id, summary: `Revoked access token "${t.name}"` });
  revalidatePath("/profile");
}

/** One-click extension setup: a 90-day token handed straight to the extension, never displayed. */
export async function createExtensionToken(): Promise<{ token?: string; user?: string; error?: string }> {
  const user = await requireRole("EDITOR");
  if (!rateLimit(`pat:${user.id}`, 10, 3_600_000)) return { error: "Too many connections. Try again later." };
  // Replace any earlier extension token so old browsers stop working.
  await db.apiToken.updateMany({ where: { userId: user.id, name: "Chrome extension", revokedAt: null }, data: { revokedAt: new Date() } });
  const token = await createToken(user.id, "Chrome extension", [...SCOPES] as Scope[], 90);
  await audit({ actorId: user.id, action: "token.create", entityType: "User", entityId: user.id, summary: "Connected the Chrome extension" });
  return { token, user: user.name ?? user.email ?? "" };
}
