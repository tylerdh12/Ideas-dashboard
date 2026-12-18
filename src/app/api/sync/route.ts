import { bearerMatches, json } from "@/lib/api";
import { env } from "@/lib/env";
import { syncFromTracker } from "@/lib/tracker-sync";

/** Scheduled pull of the tracker CSV. Call with Authorization: Bearer $SYNC_TOKEN. */
export async function POST(req: Request) {
  if (!bearerMatches(req.headers.get("authorization"), env.SYNC_TOKEN)) return json({ error: "Unauthorized" }, 401);
  try {
    const r = await syncFromTracker(null);
    return json({ created: r.created, updated: r.updated, unchanged: r.unchanged, errors: r.errors.length });
  } catch (e) {
    return json({ error: (e as Error).message }, 502);
  }
}
