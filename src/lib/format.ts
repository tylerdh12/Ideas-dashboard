import { differenceInCalendarDays, format } from "date-fns";

export function cn(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

/** Money. null/undefined means unknown and renders as an em dash, never $0. */
export function money(v: number | null | undefined, opts: { compact?: boolean } = {}) {
  if (v === null || v === undefined) return "—";
  const compact = opts.compact ?? true;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: compact ? "compact" : "standard",
    maximumFractionDigits: compact ? 1 : 0,
  }).format(v);
}

export function pct(n: number | null) {
  if (n === null || !Number.isFinite(n)) return "—";
  return `${Math.round(n * 100)}%`;
}

export function date(d: Date | string | null | undefined) {
  if (!d) return "—";
  return format(new Date(d), "MMM d, yyyy");
}

export function dateTime(d: Date | string | null | undefined) {
  if (!d) return "—";
  return format(new Date(d), "MMM d, yyyy h:mm a");
}

/** "Today", "in 3d", "5d overdue" */
export function relDue(d: Date | string | null | undefined, now = new Date()) {
  if (!d) return { text: "No date", tone: "muted" as const, days: null };
  const days = differenceInCalendarDays(new Date(d), now);
  if (days === 0) return { text: "Today", tone: "danger" as const, days };
  if (days < 0) return { text: `${-days}d overdue`, tone: "danger" as const, days };
  if (days <= 7) return { text: `in ${days}d`, tone: "warn" as const, days };
  return { text: `in ${days}d`, tone: "muted" as const, days };
}

export const toNum = (v: unknown): number | null =>
  v === null || v === undefined ? null : Number(v);
