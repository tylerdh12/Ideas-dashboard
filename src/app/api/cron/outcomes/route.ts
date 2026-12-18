import { bearerMatches, json } from "@/lib/api";
import { env } from "@/lib/env";
import { scanOutcomeMailbox } from "@/lib/workflow-jobs";

/** Call a few times a day: reads the outcomes mailbox and queues win/loss/no-bid suggestions for review. */
export async function POST(req: Request) {
  if (!bearerMatches(req.headers.get("authorization"), env.CRON_TOKEN)) return json({ error: "Unauthorized" }, 401);
  return json(await scanOutcomeMailbox());
}
