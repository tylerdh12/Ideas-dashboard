"use server";

import { z } from "zod";
import { aiEnabled, AiError, getProviderFor } from "@/lib/ai";
import { bidAssessment, brief, dealBlock, details, outline, risks } from "@/lib/ai/tasks";
import { requireRole } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";

const Kind = z.enum(["brief", "bid", "risks", "outline", "details"]);
export type AiKind = z.infer<typeof Kind>;

/**
 * Runs one AI task on a deal with the signed-in user's own model and key. Only the fields listed
 * here are sent; contacts (PSM email) are never sent to a model.
 */
export async function runAi(opportunityId: string, kind: AiKind, confirmedNoCui = false): Promise<{ ok: true; kind: AiKind; result: unknown } | { ok: false; error: string }> {
  const user = await requireRole("EDITOR");
  if (!aiEnabled) return { ok: false, error: "AI features are turned off" };
  const k = Kind.parse(kind);
  if (!rateLimit(`ai:${user.id}`, 20, 60_000)) return { ok: false, error: "Too many AI requests. Wait a minute." };
  const d = await db.opportunity.findUniqueOrThrow({ where: { id: opportunityId }, include: { agency: true, notes: { orderBy: { createdAt: "desc" }, take: 10 } } });
  // CUI never goes to a model (Tyler to the team, Dec 1).
  if (d.containsCui) return { ok: false, error: "This deal is marked as containing CUI, so AI features are off for it." };
  // The person confirms, each session, that what they are about to send has no CUI (Tyler, Dec 18: warn people about CUI).
  if (!confirmedNoCui) return { ok: false, error: "Confirm this deal has no CUI before using AI." };
  const deal = dealBlock({
    ideasId: d.ideasId, title: d.title, agency: d.agency?.name, contractingOffice: d.contractingOffice, description: d.description,
    estimatedValue: d.estimatedValue == null ? "unknown" : Number(d.estimatedValue), dueDate: d.dueDate?.toISOString().slice(0, 10),
    incumbent: d.incumbent, contractVehicle: d.contractVehicle, setAside: d.setAside, competitors: d.competitors, bidStrategy: d.bidStrategy,
    notes: d.notes.map((n) => n.body.slice(0, 1000)),
  });
  try {
    const p = await getProviderFor(user.id);
    let result: unknown;
    if (k === "brief") {
      result = await brief(p, deal);
      await db.opportunity.update({ where: { id: d.id }, data: { aiBrief: JSON.stringify(result), aiBriefAt: new Date() } });
    } else if (k === "bid") {
      // History = the team's decided deals, nearest first by agency, for "how did deals like this go?"
      const past = await db.opportunity.findMany({
        where: { stage: { in: ["WON", "LOST"] }, id: { not: d.id }, containsCui: false },
        include: { agency: true }, orderBy: { decidedAt: "desc" }, take: 60,
      });
      past.sort((a, b) => Number(b.agencyId === d.agencyId) - Number(a.agencyId === d.agencyId));
      const history = past.slice(0, 30).map((h) => `- ${h.stage} | ${h.agency?.name ?? "?"} | ${h.title} | value ${h.estimatedValue ?? "unknown"} | why: ${(h.outcomeReason ?? "not recorded").slice(0, 200)}`).join("\n") || "No decided deals yet.";
      result = await bidAssessment(p, deal, history);
    } else if (k === "details") {
      const members = await db.teamMember.findMany({ where: { active: true }, include: { assignments: { take: 40, orderBy: { opportunity: { createdAt: "desc" } }, include: { opportunity: { select: { title: true, agency: { select: { name: true } }, containsCui: true } } } } } });
      const team = members.map((m) => `- ${m.name}: ${[...new Set(m.assignments.filter((a) => !a.opportunity.containsCui).map((a) => a.opportunity.agency?.name).filter(Boolean))].slice(0, 8).join(", ") || "no history"}`).join("\n");
      result = await details(p, deal, team);
    } else if (k === "risks") result = await risks(p, deal);
    else result = await outline(p, deal);
    await audit({ actorId: user.id, action: `ai.${k}`, entityType: "Opportunity", entityId: d.id, summary: `Ran AI ${k} (confirmed no CUI)` });
    return { ok: true, kind: k, result };
  } catch (e) {
    if (e instanceof AiError) return { ok: false, error: e.message };
    console.error("ai task failed", e);
    return { ok: false, error: "The AI request failed. Check your model settings in Profile → AI." };
  }
}
