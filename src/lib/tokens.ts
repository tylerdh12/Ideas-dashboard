import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { db } from "./db";

export const SCOPES = ["intake:write", "documents:write"] as const;
export type Scope = (typeof SCOPES)[number];

const hash = (t: string) => createHash("sha256").update(t).digest("hex");

export async function createToken(userId: string, name: string, scopes: Scope[], days: number) {
  const token = `ideas_pat_${randomBytes(24).toString("base64url")}`;
  await db.apiToken.create({
    data: { userId, name, scopes, tokenHash: hash(token), prefix: token.slice(0, 14), expiresAt: new Date(Date.now() + days * 86_400_000) },
  });
  return token; // shown once, never stored in plaintext
}

/** Resolves a Bearer token to an active user with the scope, or null. */
export async function authenticateToken(header: string | null, scope: Scope) {
  const m = header?.match(/^Bearer\s+(ideas_pat_[A-Za-z0-9_-]{20,64})$/);
  if (!m) return null;
  const h = hash(m[1]);
  const row = await db.apiToken.findUnique({ where: { tokenHash: h }, include: { user: true } });
  if (!row || !timingSafeEqual(Buffer.from(row.tokenHash), Buffer.from(h))) return null;
  if (row.revokedAt || row.expiresAt < new Date() || !row.scopes.includes(scope)) return null;
  if (!row.user.active || row.user.role === "VIEWER") return null;
  await db.apiToken.update({ where: { id: row.id }, data: { lastUsedAt: new Date() } });
  return row.user;
}
