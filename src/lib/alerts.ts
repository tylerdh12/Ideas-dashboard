import { differenceInCalendarDays, startOfDay } from "date-fns";
import type { MetricOpp, OwnerRow } from "./metrics";
import { ACTIVE_STAGES, STAGE_META } from "./stages";
import { DEFAULT_ALERT_RULES, type AlertRules } from "./alert-rules";

export type Alert = { key: string; text: string; href: string; severity: "danger" | "warn" | "info"; dealId?: string };
type Row = MetricOpp & {
  ideasId?: string;
  triagedAt?: Date | null;
  stageSince?: Date;
  salesAck?: string;
  sentToSalesAt?: Date | null;
  internalDueDate?: Date | null;
  legalReviewDate?: Date | null;
  needsReReview?: boolean;
  decision?: string;
  openTasks?: { id: string; title: string; dueDate: Date | null; owner: { id: string; name: string } | null }[];
};

/**
 * Rule-based alerts: things that are about to slip or have no one on them. Shown on the Overview,
 * on /alerts, and in the daily digest. Deterministic on purpose, so everyone sees the same list.
 * Thresholds come from Admin > Alert rules (team asks: Oct 13, Oct 27, Dec 1).
 */
export function buildAlerts(rows: Row[], coverage: OwnerRow[], now = new Date(), rules: AlertRules = DEFAULT_ALERT_RULES): Alert[] {
  const today = startOfDay(now);
  const out: Alert[] = [];
  const href = (r: Row, tab?: string) => `/opportunities/${r.id}${tab ? `?tab=${tab}` : ""}`;
  const active = rows.filter((r) => ACTIVE_STAGES.includes(r.stage));

  for (const r of active) {
    if (!r.dueDate) continue;
    const days = differenceInCalendarDays(r.dueDate, today);
    if (days < 0 && days >= -30)
      out.push({ key: `overdue:${r.id}`, severity: "danger", dealId: r.id, href: href(r), text: `${r.title} was due ${-days}d ago and isn't submitted` });
    else if (days >= 0 && days <= 3)
      out.push({ key: `due:${r.id}`, severity: "danger", dealId: r.id, href: href(r), text: `${r.title} is due ${days === 0 ? "today" : `in ${days}d`}${r.owners.length ? "" : " and has no owner"}` });
    else if (days > 3 && days <= 7 && !r.owners.length)
      out.push({ key: `due-unowned:${r.id}`, severity: "warn", dealId: r.id, href: href(r), text: `${r.title} is due in ${days}d and nobody owns it` });
  }

  // Internal deadlines: internal submittal and legal review (Tia, Oct 27).
  for (const r of active) {
    for (const [d, label] of [[r.internalDueDate, "Internal due date"], [r.legalReviewDate, "Legal review"]] as const) {
      if (!d) continue;
      const days = differenceInCalendarDays(d, today);
      if (days < 0 && days >= -14) out.push({ key: `internal:${label}:${r.id}`, severity: "danger", dealId: r.id, href: href(r), text: `${label} for ${r.title} passed ${-days}d ago` });
      else if (days >= 0 && days <= rules.internalDateWarnDays) out.push({ key: `internal:${label}:${r.id}`, severity: "warn", dealId: r.id, href: href(r), text: `${label} for ${r.title} is ${days === 0 ? "today" : `in ${days}d`}` });
    }
  }

  // Tasks past due (Oct 27).
  for (const r of rows) for (const t of r.openTasks ?? []) {
    if (!t.dueDate) continue;
    const days = differenceInCalendarDays(t.dueDate, today);
    if (days < 0) out.push({ key: `task:${t.id}`, severity: "warn", dealId: r.id, href: href(r, "tasks"), text: `Task "${t.title}" on ${r.title} is ${-days}d late${t.owner ? ` (${t.owner.name})` : ""}` });
  }

  // Amendment re-opened a no-bid (Carrie, Sep 8).
  for (const r of rows) if (r.needsReReview)
    out.push({ key: `rereview:${r.id}`, severity: "warn", dealId: r.id, href: href(r, "amendments"), text: `${r.title}: an amendment moved the due date out. Take another look at the no-bid.` });

  // Idle in a stage, New included, with a limit per stage (Kirk, Oct 27; Carrie, Dec 1).
  const idle = active.filter((r) => {
    const limit = rules.stageIdleDays[r.stage as keyof AlertRules["stageIdleDays"]];
    const since = r.stageSince ?? r.updatedAt;
    return limit && differenceInCalendarDays(today, r.updatedAt) >= limit && differenceInCalendarDays(today, since) >= limit && (!r.dueDate || r.dueDate >= today);
  });
  for (const r of idle.slice(0, 30))
    out.push({ key: `stale:${r.id}`, severity: "warn", dealId: r.id, href: href(r), text: `${r.title} has sat in ${STAGE_META[r.stage].label} for ${differenceInCalendarDays(today, r.stageSince ?? r.updatedAt)} days` });

  // Sales hasn't answered (Carrie, Oct 13 / Dec 1).
  for (const r of rows) {
    if (r.salesAck !== "PENDING" || !r.sentToSalesAt || !ACTIVE_STAGES.includes(r.stage)) continue;
    const days = differenceInCalendarDays(today, r.sentToSalesAt);
    if (days >= rules.ackReminderDays) out.push({ key: `ack:${r.id}`, severity: "warn", dealId: r.id, href: href(r), text: `Sales hasn't acknowledged ${r.title} (sent ${days}d ago)` });
  }

  // No decision long after the due date: archive or update.
  const undecided = active.filter((r) => (r.decision ?? "UNDECIDED") === "UNDECIDED" && r.dueDate && differenceInCalendarDays(today, r.dueDate) > rules.undecidedPastDueDays);
  if (undecided.length)
    out.push({ key: "stale-new", severity: "info", href: "/opportunities?stage=active&due=overdue", text: `${undecided.length} deals have no bid decision ${rules.undecidedPastDueDays}+ days after their due date. Archive them or update their dates.` });

  // Submitted with no award after N days: chase the contracting officer (Lisa, Oct 27).
  for (const r of rows) {
    if (r.stage !== "SUBMITTED" || !r.submittedAt) continue;
    const days = differenceInCalendarDays(today, r.submittedAt);
    if (days >= rules.submittedFollowUpDays) out.push({ key: `chase:${r.id}`, severity: "info", dealId: r.id, href: href(r, "decision"), text: `${r.title} was submitted ${days}d ago with no award. Follow up with the contracting officer.` });
  }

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
