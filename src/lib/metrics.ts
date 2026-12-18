/**
 * Every number on every page comes from this file, so the same metric can never disagree
 * between pages (the old app showed three different win rates).
 */
import { addDays, differenceInCalendarDays, format, startOfDay, startOfMonth, startOfWeek, subDays, subMonths, subWeeks } from "date-fns";
import type { Stage } from "@/generated/prisma/enums";
import { ACTIVE_STAGES, OPEN_STAGES, PURSUIT_STAGES, STAGES, type PipelineStage } from "./stages";

export type MetricOpp = {
  id: string;
  title: string;
  stage: Stage;
  /** Configured stage, when loaded */
  pstage?: PipelineStage;
  value: number | null;
  dueDate: Date | null;
  createdAt: Date;
  updatedAt: Date;
  submittedAt: Date | null;
  decidedAt: Date | null;
  agencyId: string | null;
  agencyName: string | null;
  probability: number | null;
  owners: { id: string; name: string; isLead: boolean }[];
};

const inStages = (o: MetricOpp, s: Stage[]) => s.includes(o.stage);

export function sumValue(rows: MetricOpp[]) {
  let total = 0;
  let known = 0;
  for (const r of rows) if (r.value !== null) { total += r.value; known++; }
  return { total, known, unknown: rows.length - known, count: rows.length };
}

/** Win rate = won / (won + lost). Archived and open work is excluded on purpose. */
export function winRate(rows: MetricOpp[]) {
  const won = rows.filter((r) => r.stage === "WON").length;
  const lost = rows.filter((r) => r.stage === "LOST").length;
  const decided = won + lost;
  return { won, lost, decided, rate: decided ? won / decided : null };
}

export function stageCounts(rows: MetricOpp[]) {
  const out = Object.fromEntries(STAGES.map((s) => [s, { count: 0, value: 0, known: 0 }])) as Record<
    Stage,
    { count: number; value: number; known: number }
  >;
  for (const r of rows) {
    out[r.stage].count++;
    if (r.value !== null) { out[r.stage].value += r.value; out[r.stage].known++; }
  }
  return out;
}

export function deadlines(rows: MetricOpp[], now = new Date()) {
  const today = startOfDay(now);
  const active = rows.filter((r) => inStages(r, ACTIVE_STAGES));
  const overdue = active.filter((r) => r.dueDate && r.dueDate < today);
  const dueSoon = active.filter((r) => r.dueDate && r.dueDate >= today && r.dueDate <= addDays(today, 14));
  const upcoming = active
    .filter((r) => r.dueDate && r.dueDate >= today)
    .sort((a, b) => +a.dueDate! - +b.dueDate!);
  // Overdue but still "New" for 30+ days is almost certainly stale data, not real work.
  const stale = overdue.filter((r) => r.stage === "NEW" && differenceInCalendarDays(today, r.dueDate!) > 30);
  return { active, overdue, dueSoon, upcoming, stale };
}

export function weeklyDeadlines(rows: MetricOpp[], weeks = 8, now = new Date()) {
  const today = startOfDay(now);
  const { active } = deadlines(rows, now);
  return Array.from({ length: weeks }, (_, i) => {
    const start = addDays(today, i * 7);
    const end = addDays(start, 7);
    return {
      label: i === 0 ? "This wk" : `+${i}w`,
      count: active.filter((r) => r.dueDate && r.dueDate >= start && r.dueDate < end).length,
    };
  });
}

export type OwnerRow = {
  id: string;
  name: string;
  capacity: number | null;
  stages: Record<Stage, number>;
  /** Count per configured stage key */
  byKey: Record<string, number>;
  active: number;
  value: number;
  valueKnown: number;
  due14: number;
  overdue: number;
  nextDue: Date | null;
};

export function coverageByOwner(
  rows: MetricOpp[],
  members: { id: string; name: string; capacity: number }[],
  now = new Date(),
) {
  const today = startOfDay(now);
  const blank = (): Record<Stage, number> => Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<Stage, number>;
  const map = new Map<string, OwnerRow>();
  for (const m of members)
    map.set(m.id, { id: m.id, name: m.name, capacity: m.capacity, stages: blank(), byKey: {}, active: 0, value: 0, valueKnown: 0, due14: 0, overdue: 0, nextDue: null });
  const unassigned: OwnerRow = { id: "unassigned", name: "Unassigned", capacity: null, stages: blank(), byKey: {}, active: 0, value: 0, valueKnown: 0, due14: 0, overdue: 0, nextDue: null };

  for (const r of rows) {
    const targets = r.owners.length ? r.owners.map((o) => map.get(o.id)).filter(Boolean) as OwnerRow[] : [unassigned];
    for (const t of targets) {
      t.stages[r.stage]++;
      const k = r.pstage?.key ?? r.stage;
      t.byKey[k] = (t.byKey[k] ?? 0) + 1;
      const isActive = inStages(r, ACTIVE_STAGES);
      if (isActive) t.active++;
      if (inStages(r, OPEN_STAGES) && r.value !== null) { t.value += r.value; t.valueKnown++; }
      if (isActive && r.dueDate) {
        if (r.dueDate < today) t.overdue++;
        else {
          if (r.dueDate <= addDays(today, 14)) t.due14++;
          if (!t.nextDue || r.dueDate < t.nextDue) t.nextDue = r.dueDate;
        }
      }
    }
  }
  const list = [...map.values()].sort((a, b) => b.active - a.active || a.name.localeCompare(b.name));
  return unassigned.active || Object.values(unassigned.stages).some(Boolean) ? [unassigned, ...list] : list;
}

export function byAgency(rows: MetricOpp[]) {
  const map = new Map<string, { id: string | null; name: string; total: number; open: number; value: number; won: number; lost: number }>();
  for (const r of rows) {
    const key = r.agencyId ?? "none";
    const a = map.get(key) ?? { id: r.agencyId, name: r.agencyName ?? "No agency", total: 0, open: 0, value: 0, won: 0, lost: 0 };
    a.total++;
    if (inStages(r, OPEN_STAGES)) a.open++;
    if (r.value !== null) a.value += r.value;
    if (r.stage === "WON") a.won++;
    if (r.stage === "LOST") a.lost++;
    map.set(key, a);
  }
  return [...map.values()]
    .map((a) => ({ ...a, winRate: a.won + a.lost ? a.won / (a.won + a.lost) : null }))
    .sort((a, b) => b.total - a.total);
}

/** Monthly intake for the last `months` months, stacked by the stage each record is in today. */
export function monthlyIntake(rows: MetricOpp[], months = 12, now = new Date()) {
  const start = startOfMonth(subMonths(now, months - 1));
  const buckets = Array.from({ length: months }, (_, i) => {
    const m = startOfMonth(subMonths(now, months - 1 - i));
    return { key: format(m, "yyyy-MM"), label: format(m, "MMM yy"), count: 0, value: 0, ...Object.fromEntries(STAGES.map((s) => [s, 0])) } as Record<string, number | string> & { key: string; label: string; count: number; value: number };
  });
  const idx = new Map(buckets.map((b, i) => [b.key, i]));
  for (const r of rows) {
    if (r.createdAt < start) continue;
    const i = idx.get(format(r.createdAt, "yyyy-MM"));
    if (i === undefined) continue;
    const b = buckets[i];
    b.count++;
    b[r.stage] = (b[r.stage] as number) + 1;
    if (r.value !== null) b.value += r.value;
  }
  return buckets;
}

/** Average days from intake to award decision, only for decided records that have a decision date. */
export function cycleTime(rows: MetricOpp[]) {
  const decided = rows.filter((r) => (r.stage === "WON" || r.stage === "LOST") && r.decidedAt);
  if (!decided.length) return { days: null, n: 0 };
  const total = decided.reduce((s, r) => s + differenceInCalendarDays(r.decidedAt!, r.createdAt), 0);
  return { days: Math.round(total / decided.length), n: decided.length };
}

/**
 * Transparent, rule-based risk score from real fields only (no invented probabilities).
 * Each reason is shown in the UI so people can see why something is flagged.
 */
export function riskFor(r: MetricOpp, now = new Date()) {
  const today = startOfDay(now);
  const reasons: { label: string; points: number }[] = [];
  if (inStages(r, ACTIVE_STAGES)) {
    if (r.dueDate && r.dueDate < today) reasons.push({ label: "Past due, not submitted", points: 40 });
    else if (r.dueDate && r.dueDate <= addDays(today, 7)) reasons.push({ label: "Due within 7 days", points: 25 });
    else if (!r.dueDate) reasons.push({ label: "No due date", points: 10 });
  }
  if (!r.owners.length) reasons.push({ label: "No owner", points: 20 });
  if (r.value === null) reasons.push({ label: "No value estimate", points: 10 });
  if (differenceInCalendarDays(today, r.updatedAt) > 21) reasons.push({ label: "No update in 3+ weeks", points: 15 });
  const score = Math.min(100, reasons.reduce((s, x) => s + x.points, 0));
  const level = score >= 50 ? "High" : score >= 25 ? "Medium" : "Low";
  return { score, level: level as "High" | "Medium" | "Low", reasons };
}

export function weightedPipeline(rows: MetricOpp[]) {
  const open = rows.filter((r) => inStages(r, OPEN_STAGES) && r.value !== null && r.probability !== null);
  return { value: open.reduce((s, r) => s + r.value! * (r.probability! / 100), 0), n: open.length };
}

export function dataQuality(rows: MetricOpp[], unresolvedAliases: number, now = new Date()) {
  const open = rows.filter((r) => inStages(r, OPEN_STAGES));
  return {
    openMissingValue: open.filter((r) => r.value === null).length,
    openMissingDue: open.filter((r) => !r.dueDate).length,
    openUnassigned: open.filter((r) => !r.owners.length).length,
    stale: deadlines(rows, now).stale.length,
    unresolvedAliases,
    openCount: open.length,
  };
}

export { ACTIVE_STAGES, OPEN_STAGES, PURSUIT_STAGES };

/* ---------- The four core metrics from the July 9 meeting, and the leadership view ---------- */

type Extra = MetricOpp & {
  decision?: string;
  noBidReasons?: string[];
  reversedToNoBid?: boolean;
  rfpReleaseDate?: Date | null;
  sentToSalesAt?: Date | null;
  salesAck?: string;
  locationBase?: string | null;
  locationState?: string | null;
};

/** Notices surfaced per day (last `days` days) and per week (last `weeks` weeks), by intake date. */
export function intakeVolume(rows: MetricOpp[], now = new Date(), days = 30, weeks = 12) {
  const today = startOfDay(now);
  const daily = Array.from({ length: days }, (_, i) => {
    const d = subDays(today, days - 1 - i);
    return { key: format(d, "yyyy-MM-dd"), label: format(d, "MMM d"), count: 0 };
  });
  const weekStart = (d: Date) => startOfWeek(d, { weekStartsOn: 1 });
  const weekly = Array.from({ length: weeks }, (_, i) => {
    const d = weekStart(subWeeks(today, weeks - 1 - i));
    return { key: format(d, "yyyy-MM-dd"), label: `Wk ${format(d, "MMM d")}`, count: 0 };
  });
  const di = new Map(daily.map((b, i) => [b.key, i]));
  const wi = new Map(weekly.map((b, i) => [b.key, i]));
  for (const r of rows) {
    const d = di.get(format(r.createdAt, "yyyy-MM-dd"));
    if (d !== undefined) daily[d].count++;
    const w = wi.get(format(weekStart(r.createdAt), "yyyy-MM-dd"));
    if (w !== undefined) weekly[w].count++;
  }
  const last7 = daily.slice(-7).reduce((a, b) => a + b.count, 0);
  return { daily, weekly, perDay7: Math.round((last7 / 7) * 10) / 10 };
}

/** Bid vs no-bid from the recorded decision (not the stage), plus reversals. */
export function bidNoBid(rows: Extra[]) {
  let pursue = 0, noBid = 0, undecided = 0, reversed = 0;
  for (const r of rows) {
    if (r.decision === "PURSUE") pursue++;
    else if (r.decision === "NO_BID") noBid++;
    else undecided++;
    if (r.reversedToNoBid) reversed++;
  }
  const decided = pursue + noBid;
  return { pursue, noBid, undecided, reversed, bidRate: decided ? pursue / decided : null };
}

/** How the no-bid reasons break down. A deal with two reasons counts for both. */
export function noBidReasonCounts(rows: Extra[], labels: Record<string, string>) {
  const m = new Map<string, number>();
  let unreasoned = 0;
  for (const r of rows) {
    if (r.decision !== "NO_BID") continue;
    if (!r.noBidReasons?.length) { unreasoned++; continue; }
    for (const k of r.noBidReasons) m.set(k, (m.get(k) ?? 0) + 1);
  }
  const list = [...m.entries()].map(([k, count]) => ({ key: k, reason: labels[k] ?? k, count })).sort((a, b) => b.count - a.count);
  return { list, unreasoned };
}

const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);

/** Intake lag: release -> in the dashboard -> sent to sales ("it sat two weeks before anyone saw it"). */
export function intakeLag(rows: Extra[]) {
  const toSurface = rows.filter((r) => r.rfpReleaseDate).map((r) => Math.max(0, differenceInCalendarDays(r.createdAt, r.rfpReleaseDate!)));
  const toSales = rows.filter((r) => r.sentToSalesAt).map((r) => Math.max(0, differenceInCalendarDays(r.sentToSalesAt!, r.rfpReleaseDate ?? r.createdAt)));
  return { releaseToSurfaced: avg(toSurface), surfacedN: toSurface.length, releaseToSales: avg(toSales), salesN: toSales.length };
}

/** Open deals still sitting long after release with no decision (leadership view, Jul 16). */
export function agingSinceRelease<T extends Extra>(rows: T[], days = 14, now = new Date()): T[] {
  const today = startOfDay(now);
  return rows.filter((r) => ACTIVE_STAGES.includes(r.stage) && (r.decision ?? "UNDECIDED") === "UNDECIDED" && differenceInCalendarDays(today, r.rfpReleaseDate ?? r.createdAt) >= days);
}

/** Opportunities grouped by base/installation, falling back to state (Barney, Jul 9). */
export function byLocation(rows: Extra[]) {
  const m = new Map<string, { name: string; total: number; open: number; won: number; lost: number }>();
  for (const r of rows) {
    const name = r.locationBase?.trim() || (r.locationState ? `${r.locationState} (no base)` : "No location");
    const e = m.get(name) ?? { name, total: 0, open: 0, won: 0, lost: 0 };
    e.total++;
    if (OPEN_STAGES.includes(r.stage)) e.open++;
    if (r.stage === "WON") e.won++;
    if (r.stage === "LOST") e.lost++;
    m.set(name, e);
  }
  return [...m.values()].sort((a, b) => b.total - a.total);
}

/** Sales follow-up status counts. */
export function salesAckCounts(rows: Extra[]) {
  const c = { NOT_SENT: 0, PENDING: 0, ACKNOWLEDGED: 0, DECLINED: 0 } as Record<string, number>;
  for (const r of rows) if (r.salesAck) c[r.salesAck] = (c[r.salesAck] ?? 0) + 1;
  return c;
}
