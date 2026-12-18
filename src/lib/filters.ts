import { addDays, startOfDay } from "date-fns";
import type { Stage } from "@/generated/prisma/enums";
import { STAGE_GROUPS } from "./stages";

export type Filters = {
  q?: string;
  owner?: string; // teamMember id | "unassigned"
  stage?: string; // Stage | group key
  agency?: string; // agency id
  due?: string; // overdue | 7d | 14d | 30d | none
  account?: string;
  crm?: string; // has | missing
  ack?: string; // NOT_SENT | PENDING | ACKNOWLEDGED | DECLINED
  flag?: string; // lpta | einv | cui | rereview | location | reversed
  from?: string; // created on/after (yyyy-mm-dd)
  to?: string; // created on/before
  closed?: string; // year a closed deal was decided, for year-end closeout
};

export type SearchParams = Record<string, string | string[] | undefined>;

export function parseFilters(sp: SearchParams): Filters {
  const one = (k: string) => {
    const v = sp[k];
    return (Array.isArray(v) ? v[0] : v) || undefined;
  };
  return {
    q: one("q"), owner: one("owner"), stage: one("stage"), agency: one("agency"), due: one("due"),
    account: one("account"), crm: one("crm"), ack: one("ack"), flag: one("flag"), from: one("from"), to: one("to"), closed: one("closed"),
  };
}

/** Stage categories for a group filter (active, open, ...). A single stage is matched by its key instead. */
export function stagesFor(stage?: string): Stage[] | undefined {
  if (!stage) return undefined;
  return STAGE_GROUPS[stage]?.stages;
}

export type OppLike = {
  ideasId: string;
  tsrNumber: string | null;
  title: string;
  agencyId: string | null;
  agencyName: string | null;
  stage: Stage;
  /** Configured stage key; filters by a single stage match on this */
  stageKey?: string;
  dueDate: Date | null;
  owners: { id: string; name: string }[];
  ownerRaw: string | null;
  createdAt?: Date;
  account?: string | null;
  crmOpportunityId?: string | null;
  engagementScriptId?: string | null;
  salesAck?: string;
  lpta?: boolean;
  eInvoicing?: boolean;
  containsCui?: boolean;
  needsReReview?: boolean;
  locationNeedsReview?: boolean;
  reversedToNoBid?: boolean;
  decidedAt?: Date | null;
  decisionAt?: Date | null;
  updatedAt?: Date;
  locationBase?: string | null;
  userAgency?: string | null;
};

const dayStart = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00`) : null);

export function applyFilters<T extends OppLike>(rows: T[], f: Filters, now = new Date()): T[] {
  const stages = stagesFor(f.stage);
  const q = f.q?.trim().toLowerCase();
  const today = startOfDay(now);
  return rows.filter((o) => {
    if (stages && !stages.includes(o.stage)) return false;
    if (f.stage && !stages && (o.stageKey ?? o.stage) !== f.stage) return false;
    if (f.agency && o.agencyId !== f.agency) return false;
    if (f.owner === "unassigned" && o.owners.length > 0) return false;
    if (f.owner && f.owner !== "unassigned" && !o.owners.some((m) => m.id === f.owner)) return false;
    if (f.due) {
      const d = o.dueDate;
      if (f.due === "none") {
        if (d) return false;
      } else if (!d) return false;
      else if (f.due === "overdue") {
        if (d >= today) return false;
      } else {
        const n = parseInt(f.due, 10);
        if (d < today || d > addDays(today, n)) return false;
      }
    }
    if (f.account && o.account !== f.account) return false;
    if (f.crm === "has" && !o.crmOpportunityId) return false;
    if (f.crm === "missing" && o.crmOpportunityId) return false;
    if (f.ack && o.salesAck !== f.ack) return false;
    if (f.flag) {
      const flags: Record<string, boolean | undefined> = { lpta: o.lpta, einv: o.eInvoicing, cui: o.containsCui, rereview: o.needsReReview, location: o.locationNeedsReview, reversed: o.reversedToNoBid };
      if (f.flag in flags && !flags[f.flag]) return false;
    }
    const from = dayStart(f.from), to = dayStart(f.to);
    if (from && o.createdAt && o.createdAt < from) return false;
    if (to && o.createdAt && o.createdAt >= addDays(to, 1)) return false;
    if (f.closed) {
      if (!["WON", "LOST", "ARCHIVED"].includes(o.stage)) return false;
      const when = o.decidedAt ?? o.decisionAt ?? o.updatedAt;
      if (!when || String(when.getFullYear()) !== f.closed) return false;
    }
    if (q) {
      const hay = [o.title, o.ideasId, o.tsrNumber, o.agencyName, o.ownerRaw, o.crmOpportunityId, o.engagementScriptId, o.account, o.userAgency, o.locationBase, ...o.owners.map((m) => m.name)]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function toQuery(f: Filters, extra: Record<string, string | undefined> = {}) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...f, ...extra })) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : "";
}
