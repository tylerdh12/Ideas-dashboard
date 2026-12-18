import "server-only";
import type { Stage } from "@/generated/prisma/enums";
import { db } from "./db";
import { resolveOwners } from "./owners";
import { parseIdeasId } from "./ideas-id";
import { guessNoBidReasons } from "./no-bid";
import { bumpCounter } from "./settings";

export type RawRow = Record<string, string | undefined>;

const COLUMN_ALIASES: Record<string, string[]> = {
  ideasId: ["ideas identifier", "identifier", "ideas id", "solicitation", "solicitation #", "solicitation number"],
  tsrNumber: ["tsr", "tsr #", "tsr number"],
  title: ["title", "name", "requirement"],
  description: ["description", "details"],
  agency: ["agency", "department", "customer"],
  contractingOffice: ["contracting office", "office"],
  value: ["estimated value", "value", "estimated value (usd)", "amount"],
  dueDate: ["due date", "response due", "due"],
  closeDate: ["close date", "award date"],
  owner: ["owner", "owners", "lead", "assigned to"],
  status: ["status", "stage"],
  psmEmail: ["psm email", "psm"],
  createdAt: ["posted", "posted date", "created", "created date", "date added"],
  rfpReleaseDate: ["rfp release date", "release date", "rfp release", "released"],
  issuedDate: ["date issued", "issued", "issue date"],
  setAside: ["set-aside", "set aside", "setaside"],
  crmOpportunityId: ["sfdc id", "sfdc opportunity id", "salesforce id", "opportunity id", "dynamics id", "crm id", "crm opportunity id"],
  engagementScriptId: ["engagement script id", "script id", "engagement script"],
  account: ["account", "account name"],
  userAgency: ["user agency", "end user agency", "using agency"],
  noBidReason: ["no bid reason", "no-bid reason", "reason for no bid", "no bid reasons"],
};

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export function mapColumns(headers: string[]) {
  const map: Record<string, string> = {};
  for (const h of headers) {
    for (const [field, names] of Object.entries(COLUMN_ALIASES))
      if (!map[field] && names.includes(norm(h))) map[field] = h;
  }
  return map;
}

const STATUS_MAP: Record<string, Stage> = {
  new: "NEW", "under review": "UNDER_REVIEW", "under-review": "UNDER_REVIEW", review: "UNDER_REVIEW",
  strategy: "STRATEGY", pursuing: "PURSUING", pursue: "PURSUING", "bid prep": "BID_PREP", "bid-prep": "BID_PREP",
  submitted: "SUBMITTED", won: "WON", awarded: "WON", lost: "LOST", archived: "ARCHIVED", closed: "ARCHIVED",
  "no bid": "ARCHIVED", "no-bid": "ARCHIVED", cancelled: "ARCHIVED", canceled: "ARCHIVED",
};

export function parseStage(v?: string): Stage | null {
  if (!v) return null;
  return STATUS_MAP[norm(v)] ?? null;
}

/** "" -> null (unknown). "$1,250,000" -> 1250000. Never turns blank into 0. */
export function parseMoney(v?: string): number | null {
  if (v === undefined) return null;
  const s = v.replace(/[$,\s]/g, "");
  if (!s) return null;
  const mult = /k$/i.test(s) ? 1e3 : /m$/i.test(s) ? 1e6 : 1;
  const n = parseFloat(s.replace(/[km]$/i, ""));
  return Number.isFinite(n) ? n * mult : null;
}

export function parseDate(v?: string): Date | null {
  if (!v?.trim()) return null;
  // A four-digit year must be present: "Jul 27, 10" would otherwise silently become 2010.
  if (!/\b(19|20|21)\d{2}\b/.test(v)) return null;
  const d = new Date(v.trim());
  if (isNaN(+d)) return null;
  // Two-digit or nonsense years (the old app rendered "Jul 27, 10") are rejected rather than guessed.
  if (d.getFullYear() < 2000 || d.getFullYear() > 2100) return null;
  return d;
}

export type ImportResult = {
  rowsRead: number;
  created: number;
  updated: number;
  unchanged: number;
  merged: number;
  errors: { row: number; message: string }[];
  unresolvedOwners: string[];
  preview: { ideasId: string; action: "create" | "update" | "unchanged"; title: string; changes?: string[] }[];
};

const TRACKED = ["tsrNumber", "title", "description", "contractingOffice", "estimatedValue", "dueDate", "closeDate", "psmEmail", "ownerRaw", "stage", "rfpReleaseDate", "issuedDate", "setAside", "crmOpportunityId", "engagementScriptId", "account", "userAgency"] as const;

export async function importRows(
  rows: RawRow[],
  opts: { dryRun: boolean; source: "TRACKER" | "CSV"; actorId?: string | null; sourceLabel: string },
): Promise<ImportResult> {
  const headers = Object.keys(rows[0] ?? {});
  const col = mapColumns(headers);
  const result: ImportResult = { rowsRead: rows.length, created: 0, updated: 0, unchanged: 0, merged: 0, errors: [], unresolvedOwners: [], preview: [] };
  if (!col.ideasId || !col.title) {
    result.errors.push({ row: 0, message: `Missing required columns. Need an identifier and a title column. Found: ${headers.join(", ")}` });
    return result;
  }

  // Merge duplicate rows for the same solicitation: later non-empty values win.
  const byId = new Map<string, RawRow>();
  rows.forEach((r, i) => {
    const id = r[col.ideasId]?.trim();
    if (!id) { result.errors.push({ row: i + 2, message: "Blank identifier, row skipped" }); return; }
    const prev = byId.get(id);
    if (prev) {
      result.merged++;
      for (const [k, v] of Object.entries(r)) if (v?.trim()) prev[k] = v;
    } else byId.set(id, { ...r });
  });

  const run = opts.dryRun ? null : await db.syncRun.create({ data: { source: opts.sourceLabel, triggeredBy: opts.actorId ?? null, rowsRead: rows.length } });
  const unresolved = new Set<string>();

  for (const [ideasId, r] of byId) {
    try {
      const get = (f: string) => (col[f] ? r[col[f]]?.trim() || undefined : undefined);
      const agencyName = get("agency");
      const incoming = {
        tsrNumber: get("tsrNumber") ?? null,
        title: get("title") ?? ideasId,
        description: get("description") ?? null,
        contractingOffice: get("contractingOffice") ?? null,
        estimatedValue: parseMoney(get("value")),
        dueDate: parseDate(get("dueDate")),
        closeDate: parseDate(get("closeDate")),
        psmEmail: get("psmEmail") ?? null,
        ownerRaw: get("owner") ?? null,
        stage: parseStage(get("status")) ?? "NEW",
        rfpReleaseDate: parseDate(get("rfpReleaseDate")),
        issuedDate: parseDate(get("issuedDate")),
        setAside: get("setAside") ?? null,
        crmOpportunityId: get("crmOpportunityId") ?? null,
        engagementScriptId: get("engagementScriptId") ?? null,
        account: get("account") ?? null,
        userAgency: get("userAgency") ?? null,
      };
      const noBid = get("noBidReason");
      let dealId = ideasId;
      let orphanAmendment: string | null = null;
      // Amendments (…-0001) belong to their parent deal; they're recorded with it, not created as a deal.
      const { base, amendment } = parseIdeasId(ideasId);
      if (amendment) {
        const parent = await db.opportunity.findUnique({ where: { ideasId: base }, select: { id: true } });
        const known = await db.amendment.findUnique({ where: { ideasId: ideasId.toUpperCase() }, select: { id: true } });
        if (parent && !known) {
          result.updated++;
          result.preview.push({ ideasId, action: "update", title: incoming.title, changes: ["amendment"] });
          if (!opts.dryRun) {
            const { recordAmendment } = await import("./amendments");
            await recordAmendment({ parentId: parent.id, ideasId, userId: opts.actorId ?? null, fields: { dueDate: incoming.dueDate, closeDate: incoming.closeDate, estimatedValue: incoming.estimatedValue, rfpReleaseDate: incoming.rfpReleaseDate, issuedDate: incoming.issuedDate } });
          }
          continue;
        }
        if (known) { result.unchanged++; result.preview.push({ ideasId, action: "unchanged", title: incoming.title }); continue; }
        // Parent not tracked yet: create it under its base number and record the amendment on it.
        orphanAmendment = ideasId;
        dealId = base;
      }
      const existing = await db.opportunity.findUnique({ where: { ideasId: dealId }, include: { agency: true } });

      if (!existing) {
        result.created++;
        result.preview.push({ ideasId: dealId, action: "create", title: incoming.title, ...(orphanAmendment ? { changes: [`amendment ${orphanAmendment}`] } : {}) });
        if (opts.dryRun) continue;
        const agency = agencyName ? await db.agency.upsert({ where: { name: agencyName }, create: { name: agencyName }, update: {} }) : null;
        const { memberIds, unresolved: u } = await resolveOwners(db, incoming.ownerRaw);
        u.forEach((x) => unresolved.add(x));
        const createdAt = parseDate(get("createdAt")) ?? new Date();
        const created = await db.opportunity.create({
          data: {
            ideasId: dealId, ...incoming, agencyId: agency?.id, source: opts.source, createdAt,
            ...(noBid ? { noBidReasons: guessNoBidReasons(noBid), noBidOther: noBid } : {}),
            owners: { create: memberIds.map((id, i) => ({ teamMemberId: id, isLead: i === 0 })) },
            stageChanges: { create: { toStage: incoming.stage, changedAt: createdAt } },
          },
        });
        if (orphanAmendment) {
          const { recordAmendment } = await import("./amendments");
          await recordAmendment({ parentId: created.id, ideasId: orphanAmendment, userId: opts.actorId ?? null, fields: {} });
        }
        continue;
      }

      const locked = new Set(existing.lockedFields);
      const changes: string[] = [];
      const data: Record<string, unknown> = {};
      for (const f of TRACKED) {
        if (locked.has(f)) continue;
        const cur = existing[f];
        const next = incoming[f];
        const same = cur instanceof Date || next instanceof Date
          ? +(cur ?? 0) === +(next ?? 0)
          : String(cur ?? "") === String(next ?? "");
        if (!same && !(f === "stage" && !get("status"))) { data[f] = next; changes.push(f); }
      }
      if (agencyName && agencyName !== existing.agency?.name && !locked.has("agency")) changes.push("agency");

      if (!changes.length) { result.unchanged++; result.preview.push({ ideasId, action: "unchanged", title: incoming.title }); continue; }
      result.updated++;
      result.preview.push({ ideasId, action: "update", title: incoming.title, changes });
      if (opts.dryRun) continue;
      if (changes.includes("agency")) {
        const agency = await db.agency.upsert({ where: { name: agencyName! }, create: { name: agencyName! }, update: {} });
        data.agencyId = agency.id;
      }
      await db.opportunity.update({ where: { id: existing.id }, data });
      if (data.stage) await db.stageChange.create({ data: { opportunityId: existing.id, fromStage: existing.stage, toStage: data.stage as Stage } });
      if (changes.includes("ownerRaw") && !locked.has("owners")) {
        const { memberIds, unresolved: u } = await resolveOwners(db, incoming.ownerRaw);
        u.forEach((x) => unresolved.add(x));
        await db.opportunityOwner.deleteMany({ where: { opportunityId: existing.id } });
        await db.opportunityOwner.createMany({ data: memberIds.map((id, i) => ({ opportunityId: existing.id, teamMemberId: id, isLead: i === 0 })) });
      }
    } catch (e) {
      result.errors.push({ row: 0, message: `${ideasId}: ${(e as Error).message}` });
    }
  }
  result.unresolvedOwners = [...unresolved];
  if (!opts.dryRun) await bumpCounter("duplicatesSuppressed", result.merged);

  if (run) {
    await db.syncRun.update({
      where: { id: run.id },
      data: { finishedAt: new Date(), created: result.created, updated: result.updated, unchanged: result.unchanged, merged: result.merged, errors: result.errors },
    });
  }
  return result;
}
