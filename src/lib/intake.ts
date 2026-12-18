import "server-only";
import { queueIndex } from "./semantic";
import { z } from "zod";
import { db } from "./db";
import { audit } from "./audit";
import { mapColumns, parseDate, parseMoney } from "./import";
import { resolveOwners } from "./owners";
import { parseIdeasId } from "./ideas-id";
import { findParent, recordAmendment } from "./amendments";
import { bumpCounter } from "./settings";
import { enqueue } from "./jobs";

/** What the extension sends: whatever label/value pairs it found on the IDEAS page, plus the page text. */
export const IntakeSchema = z.object({
  url: z.string().url().max(2000),
  title: z.string().max(500).default(""),
  fields: z.record(z.string().max(80), z.string().max(5000)).refine((f) => Object.keys(f).length <= 200, "Too many fields"),
  text: z.string().max(60_000).default(""),
});
export type IntakePayload = z.infer<typeof IntakeSchema>;

/** IDEAS solicitation ids look like HC101326RA207: 6-char DoDAAC + 2-digit FY + letters + digits; amendments add -0001. */
const ID_RE = /\b([A-Z]{2}[0-9A-Z]{4}\d{2}[A-Z]{1,2}\d{3,4}(?:-\d{4})?)\b/;
const yes = (v?: string) => (v ? /^(y|yes|true|required|x|✓)/i.test(v.trim()) : undefined);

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
    rfpReleaseDate: parseDate(get("rfpReleaseDate")),
    issuedDate: parseDate(get("issuedDate")),
    setAside: get("setAside") ?? null,
    userAgency: get("userAgency") ?? null,
    lpta: yes(fields["LPTA"] ?? fields["Lowest Price Technically Acceptable"]) ?? /\bLPTA\b|lowest price technically acceptable/i.test(p.text),
    eInvoicing: yes(fields["G-Invoicing"] ?? fields["E-Invoicing"]) ?? /\bG-?Invoicing\b|\be-?invoic/i.test(p.text),
  };
}

const UPDATABLE = ["title", "tsrNumber", "description", "contractingOffice", "estimatedValue", "dueDate", "closeDate", "psmEmail", "rfpReleaseDate", "issuedDate", "setAside", "userAgency"] as const;

/** Upserts a captured notice. New deals land untriaged in the intake queue; app-edited (locked) fields are never overwritten. */
export async function intake(p: IntakePayload, userId: string) {
  const d = extractDeal(p);
  if (!d.ideasId) return { status: "error" as const, error: "Couldn't find the solicitation number on this page. Open the opportunity's detail page and try again." };
  const agency = d.agency ? await db.agency.upsert({ where: { name: d.agency }, create: { name: d.agency }, update: {} }) : null;

  // An amendment (…-0001) is kept with its parent deal, never saved as a deal of its own.
  const { base, amendment } = parseIdeasId(d.ideasId);
  if (amendment) {
    const parent = await findParent(d.ideasId);
    if (parent) {
      const r = await recordAmendment({ parentId: parent.id, ideasId: d.ideasId, userId, sourceUrl: p.url, fields: d });
      if (r.status === "unchanged") await bumpCounter("duplicatesSuppressed");
      return { status: r.status === "unchanged" ? ("unchanged" as const) : ("amendment" as const), id: parent.id, title: parent.title };
    }
    d.ideasId = base; // parent not tracked yet: create it under its base number and record the amendment on it
  }
  const existing = await db.opportunity.findUnique({ where: { ideasId: d.ideasId } });

  if (!existing) {
    const { memberIds } = await resolveOwners(db, d.ownerRaw);
    const created = await db.opportunity.create({
      data: {
        ideasId: d.ideasId, title: d.title, tsrNumber: d.tsrNumber, description: d.description, contractingOffice: d.contractingOffice,
        agencyId: agency?.id, estimatedValue: d.estimatedValue, dueDate: d.dueDate, closeDate: d.closeDate, psmEmail: d.psmEmail,
        ownerRaw: d.ownerRaw, source: "EXTENSION", sourceUrl: p.url,
        rfpReleaseDate: d.rfpReleaseDate, issuedDate: d.issuedDate, setAside: d.setAside, userAgency: d.userAgency, lpta: d.lpta, eInvoicing: d.eInvoicing,
        owners: { create: memberIds.map((id, i) => ({ teamMemberId: id, isLead: i === 0 })) },
        stageChanges: { create: { toStage: "NEW", changedById: userId } },
      },
    });
    await audit({ actorId: userId, action: "opportunity.capture", entityType: "Opportunity", entityId: created.id, summary: `Captured ${d.ideasId} from IDEAS` });
    await queueIndex(created.id, userId);
    await enqueue("notify.newNotice", { id: created.id }, `newnotice:${created.id}`, 60_000);
    if (amendment) await recordAmendment({ parentId: created.id, ideasId: `${base}-${String(amendment).padStart(4, "0")}`, userId, sourceUrl: p.url, fields: {} });
    return { status: "created" as const, id: created.id, title: created.title };
  }

  await bumpCounter("duplicatesSuppressed");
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
