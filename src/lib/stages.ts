import type { Stage } from "@/generated/prisma/enums";

export const STAGES: Stage[] = [
  "NEW",
  "UNDER_REVIEW",
  "STRATEGY",
  "PURSUING",
  "BID_PREP",
  "SUBMITTED",
  "WON",
  "LOST",
  "ARCHIVED",
];

export const STAGE_META: Record<Stage, { label: string; color: string; dot: string }> = {
  NEW: { label: "New", color: "#94a3b8", dot: "bg-slate-400" },
  UNDER_REVIEW: { label: "Under Review", color: "#38bdf8", dot: "bg-sky-400" },
  STRATEGY: { label: "Strategy", color: "#818cf8", dot: "bg-indigo-400" },
  PURSUING: { label: "Pursuing", color: "#3b82f6", dot: "bg-blue-500" },
  BID_PREP: { label: "Bid Prep", color: "#f59e0b", dot: "bg-amber-500" },
  SUBMITTED: { label: "Submitted", color: "#8b5cf6", dot: "bg-violet-500" },
  WON: { label: "Won", color: "#22c55e", dot: "bg-green-500" },
  LOST: { label: "Lost", color: "#ef4444", dot: "bg-red-500" },
  ARCHIVED: { label: "Archived", color: "#71717a", dot: "bg-zinc-500" },
};

/** Working stages: someone still has to do something before submission. */
export const ACTIVE_STAGES: Stage[] = ["NEW", "UNDER_REVIEW", "STRATEGY", "PURSUING", "BID_PREP"];
/** Pursuits: the team has decided to bid. */
export const PURSUIT_STAGES: Stage[] = ["PURSUING", "BID_PREP", "SUBMITTED"];
/** Open: not yet decided (active + submitted). */
export const OPEN_STAGES: Stage[] = [...ACTIVE_STAGES, "SUBMITTED"];
export const DECIDED_STAGES: Stage[] = ["WON", "LOST"];
export const CLOSED_STAGES: Stage[] = ["WON", "LOST", "ARCHIVED"];

export const STAGE_GROUPS: Record<string, { label: string; stages: Stage[] }> = {
  active: { label: "Active (New to Bid Prep)", stages: ACTIVE_STAGES },
  open: { label: "Open (incl. Submitted)", stages: OPEN_STAGES },
  pursuits: { label: "Pursuits (Pursuing to Submitted)", stages: PURSUIT_STAGES },
  closed: { label: "Closed (Won/Lost/Archived)", stages: CLOSED_STAGES },
};

export function isStage(v: string): v is Stage {
  return (STAGES as string[]).includes(v);
}
