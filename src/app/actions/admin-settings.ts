"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { AlertRules, saveAlertRules } from "@/lib/settings";
import { parseRecipients } from "@/lib/templates";
import type { ActionState } from "./opportunity";

const num = (fd: FormData, k: string) => parseInt(String(fd.get(k) ?? ""), 10);

export async function updateAlertRules(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole("ADMIN");
  const p = AlertRules.safeParse({
    stageIdleDays: { NEW: num(fd, "idle_NEW"), UNDER_REVIEW: num(fd, "idle_UNDER_REVIEW"), STRATEGY: num(fd, "idle_STRATEGY"), PURSUING: num(fd, "idle_PURSUING"), BID_PREP: num(fd, "idle_BID_PREP") },
    ackReminderDays: num(fd, "ackReminderDays"),
    undecidedPastDueDays: num(fd, "undecidedPastDueDays"),
    submittedFollowUpDays: num(fd, "submittedFollowUpDays"),
    internalDateWarnDays: num(fd, "internalDateWarnDays"),
  });
  if (!p.success) return { error: "Every value must be a whole number of days in range." };
  await saveAlertRules(p.data, user.id);
  await audit({ actorId: user.id, action: "settings.alerts", entityType: "Setting", entityId: "alertRules", summary: "Changed alert rules" });
  revalidatePath("/admin/settings");
  revalidatePath("/alerts");
  return { ok: true, message: "Saved" };
}

const Tpl = z.object({
  key: z.enum(["sales", "contracts"]),
  name: z.string().trim().min(2).max(80),
  to: z.string().trim().max(1000),
  cc: z.string().trim().max(1000),
  subject: z.string().trim().min(2).max(300),
  body: z.string().trim().min(2).max(10_000),
});

export async function saveEmailTemplate(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole("ADMIN");
  const p = Tpl.safeParse(Object.fromEntries(fd.entries()));
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Check the form" };
  for (const f of ["to", "cc"] as const) if (p.data[f] && !parseRecipients(p.data[f])) return { error: `"${f}" has an address that isn't valid` };
  const data = { ...p.data, marksSentToSales: p.data.key === "sales" };
  await db.emailTemplate.upsert({ where: { key: p.data.key }, create: data, update: data });
  await audit({ actorId: user.id, action: "settings.template", entityType: "EmailTemplate", entityId: p.data.key, summary: `Edited the "${p.data.name}" email template` });
  revalidatePath("/admin/settings");
  return { ok: true, message: "Saved" };
}

/** Apply or dismiss a win/loss/no-bid notice found in the outcomes mailbox. */
export async function decideOutcomeSuggestion(id: string, apply: boolean, opportunityId?: string) {
  const user = await requireRole("ADMIN");
  const s = await db.outcomeSuggestion.findUniqueOrThrow({ where: { id } });
  if (s.status !== "PENDING") return;
  const target = opportunityId ?? s.opportunityId;
  if (apply) {
    if (!target) throw new Error("Pick the deal this notice is about");
    const { moveStage } = await import("./opportunity");
    const result = s.result;
    if (result === "WON" || result === "LOST") {
      await db.opportunity.update({ where: { id: target }, data: { awardedTo: s.awardedTo ?? undefined } });
      await moveStage(target, result);
    } else if (result === "NO_BID") {
      // Record it as a real no-bid decision so bid/no-bid and no-bid reason reports count it.
      const d = await db.opportunity.findUniqueOrThrow({ where: { id: target }, select: { decision: true, noBidReasons: true } });
      if (d.decision !== "NO_BID") {
        const now = new Date();
        await db.opportunity.update({
          where: { id: target },
          data: {
            decision: "NO_BID", decisionAt: now, decisionById: user.id, needsReReview: false, reReviewReason: null,
            ...(d.noBidReasons.length ? {} : { noBidReasons: ["OTHER"], noBidOther: "From award mailbox notice" }),
            ...(d.decision === "PURSUE" ? { reversedToNoBid: true, reversedAt: now } : {}),
          },
        });
      }
      await moveStage(target, "ARCHIVED");
    } else if (result === "CANCELLED") {
      await moveStage(target, "ARCHIVED");
    } else throw new Error("Choose won or lost first");
    await audit({ actorId: user.id, action: "outcome.apply", entityType: "Opportunity", entityId: target, summary: `Applied ${result.toLowerCase()} from email "${s.subject.slice(0, 80)}"` });
  }
  await db.outcomeSuggestion.update({ where: { id }, data: { status: apply ? "APPLIED" : "DISMISSED", decidedById: user.id, decidedAt: new Date(), opportunityId: target } });
  revalidatePath("/admin/outcomes");
}

export async function setSuggestionResult(id: string, result: "WON" | "LOST") {
  await requireRole("ADMIN");
  await db.outcomeSuggestion.update({ where: { id }, data: { result } });
  revalidatePath("/admin/outcomes");
}
