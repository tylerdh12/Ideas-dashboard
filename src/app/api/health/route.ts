import { db } from "@/lib/db";
import { json } from "@/lib/api";

export const dynamic = "force-dynamic";

/** Liveness + database check for load balancers. Reveals nothing else. */
export async function GET() {
  try {
    await db.$queryRawUnsafe("SELECT 1");
    return json({ ok: true });
  } catch {
    return json({ ok: false }, 503);
  }
}
