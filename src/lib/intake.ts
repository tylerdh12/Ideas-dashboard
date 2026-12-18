import "server-only";
import { queueIndex } from "./semantic";
import { z } from "zod";
import { db } from "./db";
import { audit } from "./audit";
import { mapColumns, parseDate, parseMoney } from "./import";
import { resolveOwners } from "./owners";

/** What the extension sends: whatever label/value pairs it found on the IDEAS page, plus the page text. */
export const IntakeSchema = z.object({
  url: z.string().url().max(2000),
  title: z.string().max(500).default(""),
  fields: z.record(z.string().max(80), z.string().max(5000)).refine((f) => Object.keys(f).length <= 200, "Too many fields"),
  text: z.string().max(60_000).default(""),
});
export type IntakePayload = z.infer<typeof IntakeSchema>;

/** IDEAS solicitation ids look like HC101326RA207: 6-char DoDAAC + 2-digit FY + letters + digits. */
const ID_RE = /\b([A-Z]{2}[0-9A-Z]{4}\d{2}[A-Z]{1,2}\d{3,4})\b/;

export function extractDeal(p: IntakePayload) {
  const fields = Object.fromEntries(Object.entries(p.fields).map(([k, v]) => [k.trim(), v.trim()]));
  const col = mapColumns(Object.keys(fields));
  const get = (f: string) => (col[f] ? fields[col[f]] || undefined : undefined);
  const ideasId = (get("ideasId")?.match(ID_RE)?.[1] ?? get("ideasId") ?? p.text.match(ID_RE)?.[1] ?? p.url.match(ID_RE)?.[1])?.slice(0, 40);
  const title = (get("title") ?? p.title.replace(/\s*[|-]\s*IDEAS.*$/i, "")).slice(0, 300);
  return {
    ideasId: ideasId ?? null,
    title: title || ideasId || "Untitled notice",
    tsrNumber: get("tsrNumber") ?? null,
    description: get("description") ?? null,
    contractingOffice: get("contractingOffice") ?? null,
    agency: get("agency") ?? null,
    estimatedValue: parseMoney(get("value")),
    dueDate: parseDate(get("dueDate")),
    closeDate: parseDate(get("closeDate")),
    psmEmail: get("psmEmail") ?? null,
    ownerRaw: get("owner") ?? null,
  };
}

const UPDATABLE = ["title", "tsrNumber", "description", "contractingOffice", "estimatedValue", "dueDate", "closeDate", "psmEmail"] as const;

/** Upserts a captured notice. New deals land untriaged in the intake queue; app-edited (locked) fields are never overwritten. */
export async function intake(p: IntakePayload, userId: string) {
  const d = extractDeal(p);
  if (!d.ideasId) return { status: "error" as const, error: "Couldn't find the solicitation number on this page. Open the opportunity's detail page and try again." };
  const agency = d.agency ? await db.agency.upsert({ where: { name: d.agency }, create: { name: d.agency }, update: {} }) : null;
  const existing = await db.opportunity.findUnique({ where: { ideasId: d.ideasId } });

  if (!existing) {
    const { memberIds } = await resolveOwners(db, d.ownerRaw);
    const created = await db.opportunity.create({
      data: {
        ideasId: d.ideasId, title: d.title, tsrNumber: d.tsrNumber, description: d.description, contractingOffice: d.contractingOffice,
        agencyId: agency?.id, estimatedValue: d.estimatedValue, dueDate: d.dueDate, closeDate: d.closeDate, psmEmail: d.psmEmail,
        ownerRaw: d.ownerRaw, source: "EXTENSION", sourceUrl: p.url,
        owners: { create: memberIds.map((id, i) => ({ teamMemberId: id, isLead: i === 0 })) },
        stageChanges: { create: { toStage: "NEW", changedById: userId } },
      },
    });
    await audit({ actorId: userId, action: "opportunity.capture", entityType: "Opportunity", entityId: created.id, summary: `Captured ${d.ideasId} from IDEAS` });
    await queueIndex(created.id, userId);
    return { status: "created" as const, id: created.id, title: created.title };
  }

  const locked = new Set(existing.lockedFields);
  const data: Record<string, unknown> = {};
  for (const f of UPDATABLE) {
    const next = d[f];
    if (next == null || locked.has(f)) continue; // never blank out a field because the page didn't show it
    const cur = existing[f];
    const same = next instanceof Date ? +(cur as Date | null ?? 0) === +next : String(cur ?? "") === String(next);
    if (!same) data[f] = next;
  }
  if (agency && agency.id !== existing.agencyId && !locked.has("agency")) data.agencyId = agency.id;
  if (!existing.sourceUrl) data.sourceUrl = p.url;
  if (!Object.keys(data).length) return { status: "unchanged" as const, id: existing.id, title: existing.title };
  await db.opportunity.update({ where: { id: existing.id }, data });
  await audit({ actorId: userId, action: "opportunity.capture", entityType: "Opportunity", entityId: existing.id, summary: `Re-captured ${d.ideasId}; updated ${Object.keys(data).join(", ")}` });
  await queueIndex(existing.id, userId);
  return { status: "updated" as const, id: existing.id, title: existing.title };
}
