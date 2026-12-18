"use server";

import { z } from "zod";
import { aiEnabled, getProviderFor } from "@/lib/ai";
import { questionToFilters } from "@/lib/ai/tasks";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { toQuery } from "@/lib/filters";
import { rateLimit } from "@/lib/rate-limit";

export async function searchDeals(q: string) {
  await requireRole("VIEWER", { readOnly: true });
  const term = z.string().trim().min(2).max(100).safeParse(q);
  if (!term.success) return [];
  const rows = await db.opportunity.findMany({
    where: {
      OR: [
        { title: { contains: term.data, mode: "insensitive" } },
        { ideasId: { contains: term.data, mode: "insensitive" } },
        { tsrNumber: { contains: term.data, mode: "insensitive" } },
      ],
    },
    select: { id: true, title: true, ideasId: true, stage: true },
    take: 8,
    orderBy: { updatedAt: "desc" },
  });
  return rows;
}

/** Natural-language question -> filtered URL. The model only picks filters; the app runs the query. */
export async function askPipeline(question: string): Promise<{ url?: string; error?: string }> {
  const user = await requireRole("VIEWER", { readOnly: true });
  if (!aiEnabled) return { error: "AI assist is turned off" };
  const q = z.string().trim().min(3).max(500).safeParse(question);
  if (!q.success) return { error: "Ask a longer question" };
  if (!rateLimit(`ai:${user.id}`, 20, 60_000)) return { error: "Too many AI requests; wait a minute" };
  const [agencies, members] = await Promise.all([
    db.agency.findMany({ select: { id: true, name: true } }),
    db.teamMember.findMany({ select: { id: true, name: true } }),
  ]);
  try {
    const f = await questionToFilters(await getProviderFor(user.id), q.data, agencies.map((a) => a.name), members.map((m) => m.name));
    const agency = agencies.find((a) => a.name === f.agency)?.id;
    const owner = f.owner === "unassigned" ? "unassigned" : members.find((m) => m.name === f.owner)?.id;
    const path = { opportunities: "/opportunities", pipeline: "/pipeline", analytics: "/analytics", risk: "/risk" }[f.view];
    return { url: path + toQuery({ q: f.q ?? undefined, stage: f.stage ?? undefined, agency, owner, due: f.due ?? undefined }) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
