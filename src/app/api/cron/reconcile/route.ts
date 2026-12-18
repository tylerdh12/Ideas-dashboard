import { bearerMatches, json } from "@/lib/api";
import { env } from "@/lib/env";
import { enqueue } from "@/lib/jobs";

/** Nightly: queue a full rewrite of the Google Sheet mirror to fix any drift. */
export async function POST(req: Request) {
  if (!bearerMatches(req.headers.get("authorization"), env.CRON_TOKEN)) return json({ error: "Unauthorized" }, 401);
  await enqueue("sheet.reconcile", {}, "sheet:reconcile");
  return json({ queued: true });
}
