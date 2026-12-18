"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { getPipeline, savePipeline, saveNoBidOptions } from "@/lib/pipeline";
import { NoBidOptionsSchema } from "@/lib/no-bid";
import { PipelineStagesSchema, STAGES, resolveStage } from "@/lib/stages";
import type { ActionState } from "./opportunity";

const firstIssue = (e: z.ZodError) => e.issues[0]?.message ?? "Check the values and try again.";

/**
 * Saves the admin's stage list. Deals in a removed stage move to the stage the admin picked for them,
 * and deals in a stage whose category changed take the new category, so reports stay right.
 */
export async function saveStages(input: unknown, moves: Record<string, string>): Promise<ActionState> {
  const user = await requireRole("ADMIN");
  const p = PipelineStagesSchema.safeParse(input);
  if (!p.success) return { error: firstIssue(p.error) };
  const next = p.data;
  const before = await getPipeline();
  const keys = new Set(next.map((s) => s.key));

  // Deals created by intake have no stage key yet; pin them to the stage they show in today.
  for (const kind of STAGES) {
    const key = resolveStage(before, kind, null).key;
    await db.opportunity.updateMany({ where: { stage: kind, stageKey: null }, data: { stageKey: key } });
  }
  // Removed stages: move their deals.
  const removed = before.filter((s) => !keys.has(s.key));
  let moved = 0;
  for (const r of removed) {
    const count = await db.opportunity.count({ where: { stageKey: r.key } });
    if (!count) continue;
    const to = next.find((s) => s.key === moves[r.key]);
    if (!to) return { error: `Pick where the ${count} deal${count === 1 ? "" : "s"} in ${r.label} should go.` };
    const deals = await db.opportunity.findMany({ where: { stageKey: r.key }, select: { id: true, stage: true } });
    await db.$transaction([
      db.opportunity.updateMany({ where: { stageKey: r.key }, data: { stageKey: to.key, stage: to.kind } }),
      db.stageChange.createMany({ data: deals.map((d) => ({ opportunityId: d.id, fromStage: d.stage, toStage: to.kind, fromKey: r.key, toKey: to.key, changedById: user.id })) }),
    ]);
    moved += count;
  }
  // Category changes on kept stages.
  for (const s of next) await db.opportunity.updateMany({ where: { stageKey: s.key, NOT: { stage: s.kind } }, data: { stage: s.kind } });

  await savePipeline(next, user.id);
  const added = next.filter((s) => !before.some((b) => b.key === s.key)).map((s) => s.label);
  await audit({
    actorId: user.id, action: "settings.stages", entityType: "Setting", entityId: "pipelineStages",
    summary: `Changed stages${added.length ? `; added ${added.join(", ")}` : ""}${removed.length ? `; removed ${removed.map((r) => r.label).join(", ")}` : ""}${moved ? `; moved ${moved} deals` : ""}`,
    changes: { stages: { from: before.map((s) => s.label), to: next.map((s) => s.label) } },
  });
  revalidatePath("/", "layout");
  return { ok: true, message: moved ? `Saved. Moved ${moved} deal${moved === 1 ? "" : "s"}.` : "Saved" };
}

export async function saveNoBidReasons(input: unknown): Promise<ActionState> {
  const user = await requireRole("ADMIN");
  const p = NoBidOptionsSchema.safeParse(input);
  if (!p.success) return { error: firstIssue(p.error) };
  await saveNoBidOptions(p.data, user.id);
  await audit({ actorId: user.id, action: "settings.noBidReasons", entityType: "Setting", entityId: "noBidReasons", summary: `No-bid reasons: ${p.data.filter((r) => r.active).map((r) => r.label).join(", ")}` });
  revalidatePath("/", "layout");
  return { ok: true, message: "Saved" };
}
