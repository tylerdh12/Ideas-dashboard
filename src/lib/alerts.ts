import { differenceInCalendarDays, startOfDay } from "date-fns";
import type { MetricOpp, OwnerRow } from "./metrics";
import { ACTIVE_STAGES } from "./stages";

export type Alert = { key: string; text: string; href: string; severity: "danger" | "warn" | "info"; dealId?: string };
type Row = MetricOpp & { ideasId?: string; triagedAt?: Date | null };

/**
 * Rule-based alerts: things that are about to slip or have no one on them. Shown on the Overview,
 * on /alerts, and in the daily digest. Deterministic on purpose, so everyone sees the same list.
 */
export function buildAlerts(rows: Row[], coverage: OwnerRow[], now = new Date()): Alert[] {
  const today = startOfDay(now);
  const out: Alert[] = [];
  const active = rows.filter((r) => ACTIVE_STAGES.includes(r.stage));

  for (const r of active) {
    if (!r.dueDate) continue;
    const days = differenceInCalendarDays(r.dueDate, today);
    if (days < 0 && days >= -30)
      out.push({ key: `overdue:${r.id}`, severity: "danger", dealId: r.id, href: `/opportunities/${r.id}`, text: `${r.title} was due ${-days}d ago and isn't submitted` });
    else if (days >= 0 && days <= 3)
      out.push({ key: `due:${r.id}`, severity: "danger", dealId: r.id, href: `/opportunities/${r.id}`, text: `${r.title} is due ${days === 0 ? "today" : `in ${days}d`}${r.owners.length ? "" : " and has no owner"}` });
    else if (days > 3 && days <= 7 && !r.owners.length)
      out.push({ key: `due-unowned:${r.id}`, severity: "warn", dealId: r.id, href: `/opportunities/${r.id}`, text: `${r.title} is due in ${days}d and nobody owns it` });
  }

  const stale = active.filter((r) => r.stage !== "NEW" && differenceInCalendarDays(today, r.updatedAt) >= 21 && (!r.dueDate || r.dueDate >= today));
  for (const r of stale.slice(0, 20))
    out.push({ key: `stale:${r.id}`, severity: "warn", dealId: r.id, href: `/opportunities/${r.id}`, text: `${r.title} hasn't been touched in ${differenceInCalendarDays(today, r.updatedAt)} days` });

  const dead = active.filter((r) => r.stage === "NEW" && r.dueDate && differenceInCalendarDays(today, r.dueDate) > 30);
  if (dead.length)
    out.push({ key: "stale-new", severity: "info", href: "/opportunities?stage=NEW&due=overdue", text: `${dead.length} New deals are 30+ days past due. Archive them or update their dates.` });

  const untriaged = rows.filter((r) => r.triagedAt === null && r.stage === "NEW");
  if (untriaged.length)
    out.push({ key: "intake", severity: "info", href: "/intake", text: `${untriaged.length} new notice${untriaged.length === 1 ? "" : "s"} waiting in the intake queue` });

  for (const o of coverage) {
    if (o.id === "unassigned" || !o.capacity) continue;
    if (o.active > o.capacity)
      out.push({ key: `overload:${o.id}`, severity: "warn", href: `/opportunities?owner=${o.id}&stage=active`, text: `${o.name} has ${o.active} active deals against a capacity of ${o.capacity}` });
    if (o.due14 >= 4)
      out.push({ key: `crunch:${o.id}`, severity: "warn", href: `/opportunities?owner=${o.id}&due=14`, text: `${o.name} has ${o.due14} responses due in the next 14 days` });
  }

  const rank = { danger: 0, warn: 1, info: 2 } as const;
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

