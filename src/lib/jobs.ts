import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "./db";
import { dbSchema } from "./db-url";

/**
 * Durable job queue in Postgres. Work that talks to Google (sheet mirror, Drive copies) goes
 * through here so a Google outage never blocks or loses a user's edit. Run the worker with
 * `pnpm worker` or call POST /api/cron/jobs on a schedule.
 */
export type JobKind = "sheet.upsert" | "sheet.reconcile" | "drive.syncDoc" | "embed.deal" | "notify.newNotice" | "drive.bidFolders" | "outcomes.scan";

export async function enqueue(kind: JobKind, payload: Prisma.InputJsonValue = {}, dedupeKey?: string, delayMs = 0) {
  if (dedupeKey) {
    const queued = await db.job.findFirst({ where: { dedupeKey, status: "QUEUED" }, select: { id: true } });
    if (queued) return queued.id;
  }
  const job = await db.job.create({ data: { kind, payload, dedupeKey, runAfter: new Date(Date.now() + delayMs) } });
  return job.id;
}

type Handler = (payload: Record<string, unknown>) => Promise<void>;
const handlers = new Map<string, Handler>();
export const registerJob = (kind: JobKind, h: Handler) => handlers.set(kind, h);

/** Claims up to `limit` due jobs with SKIP LOCKED so several workers can run safely. */
export async function runDueJobs(limit = 25) {
  // Raw SQL doesn't get Prisma's schema mapping, so name the table with DB_SCHEMA (validated identifier).
  const t = `"${dbSchema()}"."Job"`;
  const claimed = await db.$queryRawUnsafe<{ id: string }[]>(
    `UPDATE ${t} SET status = 'RUNNING', "lockedAt" = now(), attempts = attempts + 1
       WHERE id IN (SELECT id FROM ${t} WHERE (status = 'QUEUED' AND "runAfter" <= now())
                       OR (status = 'RUNNING' AND "lockedAt" < now() - interval '10 minutes')
                     ORDER BY "runAfter" LIMIT $1 FOR UPDATE SKIP LOCKED)
     RETURNING id`, limit);
  let ok = 0, failed = 0;
  for (const { id } of claimed) {
    const job = await db.job.findUniqueOrThrow({ where: { id } });
    const h = handlers.get(job.kind);
    try {
      if (!h) throw new Error(`No handler for ${job.kind}`);
      await h((job.payload ?? {}) as Record<string, unknown>);
      await db.job.update({ where: { id }, data: { status: "DONE", lastError: null } });
      ok++;
    } catch (e) {
      failed++;
      const giveUp = job.attempts >= 8;
      await db.job.update({
        where: { id },
        data: { status: giveUp ? "FAILED" : "QUEUED", lastError: String((e as Error).message).slice(0, 2000), runAfter: new Date(Date.now() + 2 ** job.attempts * 15_000) },
      });
    }
  }
  // Keep the table small: finished jobs older than 14 days are removed.
  await db.job.deleteMany({ where: { status: "DONE", updatedAt: { lt: new Date(Date.now() - 14 * 86_400_000) } } });
  return { claimed: claimed.length, ok, failed };
}
