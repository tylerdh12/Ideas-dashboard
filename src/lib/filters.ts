import { addDays, startOfDay } from "date-fns";
import type { Stage } from "@/generated/prisma/enums";
import { STAGE_GROUPS, isStage } from "./stages";

export type Filters = {
  q?: string;
  owner?: string; // teamMember id | "unassigned"
  stage?: string; // Stage | group key
  agency?: string; // agency id
  due?: string; // overdue | 7d | 14d | 30d | none
};

export type SearchParams = Record<string, string | string[] | undefined>;

export function parseFilters(sp: SearchParams): Filters {
  const one = (k: string) => {
    const v = sp[k];
    return (Array.isArray(v) ? v[0] : v) || undefined;
  };
  return { q: one("q"), owner: one("owner"), stage: one("stage"), agency: one("agency"), due: one("due") };
}

export function stagesFor(stage?: string): Stage[] | undefined {
  if (!stage) return undefined;
  if (isStage(stage)) return [stage];
  return STAGE_GROUPS[stage]?.stages;
}

export type OppLike = {
  ideasId: string;
  tsrNumber: string | null;
  title: string;
  agencyId: string | null;
  agencyName: string | null;
  stage: Stage;
  dueDate: Date | null;
  owners: { id: string; name: string }[];
  ownerRaw: string | null;
};

export function applyFilters<T extends OppLike>(rows: T[], f: Filters, now = new Date()): T[] {
  const stages = stagesFor(f.stage);
  const q = f.q?.trim().toLowerCase();
  const today = startOfDay(now);
  return rows.filter((o) => {
    if (stages && !stages.includes(o.stage)) return false;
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
    if (q) {
      const hay = [o.title, o.ideasId, o.tsrNumber, o.agencyName, o.ownerRaw, ...o.owners.map((m) => m.name)]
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
