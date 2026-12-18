import "server-only";
import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";

export const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });

/** Constant-time check of a static bearer secret (cron/sync endpoints). */
export function bearerMatches(header: string | null, secret: string | undefined) {
  if (!secret || !header?.startsWith("Bearer ")) return false;
  const a = Buffer.from(header.slice(7));
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Reads a request body with a hard byte cap, so a huge body can't exhaust memory. */
export async function readCapped(req: Request, maxBytes: number) {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > maxBytes) return null;
  const buf = Buffer.from(await req.arrayBuffer());
  return buf.length > maxBytes ? null : buf;
}
