"use server";

import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { semanticSearch } from "@/lib/semantic";

export async function searchByMeaning(q: string): Promise<{ results?: { id: string; title: string; ideasId: string; stage: string; score: number; via: string }[]; error?: string }> {
  const user = await requireRole("VIEWER", { readOnly: true });
  const query = z.string().trim().min(3, "Type a few words").max(500).safeParse(q);
  if (!query.success) return { error: query.error.issues[0].message };
  if (!rateLimit(`sem:${user.id}`, 20, 60_000)) return { error: "Slow down a little" };
  try {
    const hits = await semanticSearch(user.id, query.data, 25);
    const deals = await db.opportunity.findMany({ where: { id: { in: hits.map((h) => h.id) } }, select: { id: true, title: true, ideasId: true, stage: true } });
    const byId = new Map(deals.map((d) => [d.id, d]));
    return { results: hits.flatMap((h) => { const d = byId.get(h.id); return d ? [{ ...d, score: h.score, via: h.via }] : []; }) };
  } catch (e) {
    return { error: (e as Error).message.slice(0, 200) };
  }
}
