import { bearerMatches, json } from "@/lib/api";
import { env } from "@/lib/env";
import { sendDigests } from "@/lib/digest";

/** Call once each weekday morning from the scheduler. */
export async function POST(req: Request) {
  if (!bearerMatches(req.headers.get("authorization"), env.CRON_TOKEN)) return json({ error: "Unauthorized" }, 401);
  return json(await sendDigests());
}
