import { authenticateToken } from "@/lib/tokens";
import { rateLimit } from "@/lib/rate-limit";
import { json, readCapped } from "@/lib/api";
import { intake, IntakeSchema } from "@/lib/intake";
import { env } from "@/lib/env";

/** Called by the Chrome extension with the user's personal access token. */
export async function POST(req: Request) {
  const user = await authenticateToken(req.headers.get("authorization"), "intake:write");
  if (!user) return json({ error: "Not connected. Click Connect in the extension." }, 401);
  if (!rateLimit(`intake:${user.id}`, 60, 60_000)) return json({ error: "Too many requests. Wait a minute and try again." }, 429);
  const raw = await readCapped(req, 512 * 1024);
  if (!raw) return json({ error: "Page is too large to send" }, 413);
  let parsed;
  try {
    parsed = IntakeSchema.safeParse(JSON.parse(raw.toString("utf8")));
  } catch {
    return json({ error: "Bad request" }, 400);
  }
  if (!parsed.success) return json({ error: "Bad request" }, 400);
  const r = await intake(parsed.data, user.id);
  if (r.status === "error") return json({ error: r.error }, 422);
  const base = env.APP_URL ?? new URL(req.url).origin;
  return json({ status: r.status, id: r.id, title: r.title, url: `${base}/opportunities/${r.id}` });
}
