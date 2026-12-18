import "server-only";
import { cache } from "react";
import { db } from "./db";
import { DEFAULT_NO_BID_OPTIONS, NoBidOptionsSchema, type NoBidOption } from "./no-bid";
import { DEFAULT_PIPELINE, PipelineStagesSchema, type PipelineStage } from "./stages";

/** The admin-configured stages, in board order. Defaults to the original nine until an admin edits them. */
export const getPipeline = cache(async (): Promise<PipelineStage[]> => {
  const row = await db.setting.findUnique({ where: { key: "pipelineStages" } });
  const parsed = PipelineStagesSchema.safeParse(row?.value);
  return parsed.success ? parsed.data : DEFAULT_PIPELINE;
});

export async function savePipeline(list: PipelineStage[], userId: string) {
  const value = PipelineStagesSchema.parse(list);
  await db.setting.upsert({ where: { key: "pipelineStages" }, create: { key: "pipelineStages", value, updatedById: userId }, update: { value, updatedById: userId } });
  return value;
}

/** The admin-edited no-bid reason picklist (Carrie's 12 plus Other until an admin changes it). */
export const getNoBidOptions = cache(async (): Promise<NoBidOption[]> => {
  const row = await db.setting.findUnique({ where: { key: "noBidReasons" } });
  const parsed = NoBidOptionsSchema.safeParse(row?.value);
  return parsed.success ? parsed.data : DEFAULT_NO_BID_OPTIONS;
});

export async function saveNoBidOptions(list: NoBidOption[], userId: string) {
  const value = NoBidOptionsSchema.parse(list);
  await db.setting.upsert({ where: { key: "noBidReasons" }, create: { key: "noBidReasons", value, updatedById: userId }, update: { value, updatedById: userId } });
  return value;
}
