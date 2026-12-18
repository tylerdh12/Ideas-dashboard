import { bearerMatches, json } from "@/lib/api";
import { env } from "@/lib/env";
import { runDueJobs } from "@/lib/jobs";
import "@/lib/sheet-mirror"; // registers sheet.* handlers
import "@/lib/drive-sync"; // registers drive.* handlers
import "@/lib/semantic"; // registers embed.* handlers
import "@/lib/workflow-jobs"; // registers notify/bid-folder/outcome handlers

/** Run due background jobs. Call every minute from a scheduler (or run `pnpm worker` instead). */
export async function POST(req: Request) {
  if (!bearerMatches(req.headers.get("authorization"), env.CRON_TOKEN)) return json({ error: "Unauthorized" }, 401);
  return json(await runDueJobs(50));
}
