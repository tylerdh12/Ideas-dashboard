import { z } from "zod";
import type { Stage } from "@/generated/prisma/enums";

/**
 * Stage *categories*. Every deal has one, and all logic (alerts, win rate, pipeline value, phases) runs on
 * it. The stages people see are configured by admins (see PipelineStage below): each one counts as one
 * of these categories, so admins can add, rename, recolor, reorder and remove stages without breaking reports.
 */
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
  submitted: { label: "Submitted (awaiting award)", stages: ["SUBMITTED"] },
  closed: { label: "Closed (Won/Lost/Archived)", stages: CLOSED_STAGES },
};

export function isStage(v: string): v is Stage {
  return (STAGES as string[]).includes(v);
}

/**
 * The proposal team's four process phases (Oct 27), mapped onto our stages so both views agree.
 * The government's own phase (RFI, draft, final...) is a separate field, `solicitationPhase`.
 */
export const PHASES: { key: string; label: string; stages: Stage[] }[] = [
  { key: "intake", label: "Intake & disbursement", stages: ["NEW"] },
  { key: "decision", label: "Bid / no-bid", stages: ["UNDER_REVIEW", "STRATEGY"] },
  { key: "alignment", label: "Alignment & deliverables", stages: ["PURSUING", "BID_PREP"] },
  { key: "submission", label: "Submission & award", stages: ["SUBMITTED", "WON", "LOST"] },
  { key: "closed", label: "Closed", stages: ["ARCHIVED"] },
];
export const phaseOf = (s: Stage) => PHASES.find((p) => p.stages.includes(s))!;

export const SOLICITATION_PHASES = [
  { key: "RFI", label: "RFI" },
  { key: "DRAFT", label: "Draft" },
  { key: "FINAL", label: "Final" },
  { key: "NEGOTIATION", label: "Negotiation" },
  { key: "EVALUATION", label: "Evaluation" },
] as const;

// ---------- Configurable stages (Tyler, Dec 18: "add or remove stages however we want") ----------

export type PipelineStage = { key: string; label: string; color: string; kind: Stage };

export const DEFAULT_PIPELINE: PipelineStage[] = STAGES.map((s) => ({ key: s, label: STAGE_META[s].label, color: STAGE_META[s].color, kind: s }));

/** Categories the app moves deals into by itself, so each needs at least one stage. */
export const REQUIRED_KINDS: Stage[] = ["NEW", "WON", "LOST", "ARCHIVED"];

export const KIND_HELP: Record<Stage, string> = {
  NEW: "New intake, not looked at yet",
  UNDER_REVIEW: "Being reviewed",
  STRATEGY: "Working out the approach",
  PURSUING: "Decided to bid",
  BID_PREP: "Writing the response",
  SUBMITTED: "Sent, waiting on award",
  WON: "Awarded to us",
  LOST: "Awarded to someone else",
  ARCHIVED: "Closed without a bid",
};

const KIND_ENUM = z.enum(STAGES as [Stage, ...Stage[]]);
export const PipelineStagesSchema = z
  .array(z.object({
    key: z.string().regex(/^[A-Z][A-Z0-9_]{0,39}$/, "Stage keys are capital letters, digits and underscores"),
    label: z.string().trim().min(1, "Every stage needs a name").max(40),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Colors are hex, like #3b82f6"),
    kind: KIND_ENUM,
  }))
  .min(1)
  .max(30)
  .superRefine((list, ctx) => {
    const keys = new Set<string>();
    for (const s of list) {
      if (keys.has(s.key)) ctx.addIssue({ code: "custom", message: `Two stages share the key ${s.key}` });
      keys.add(s.key);
    }
    for (const k of REQUIRED_KINDS) if (!list.some((s) => s.kind === k)) ctx.addIssue({ code: "custom", message: `Keep at least one stage that counts as ${STAGE_META[k].label}. The app moves deals there itself.` });
  });

/** A stage key from a label: "Legal review" -> "LEGAL_REVIEW". */
export const stageKeyFrom = (label: string) => label.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^(\d)/, "S$1").slice(0, 40) || "STAGE";

/** The configured stage a deal is in. Falls back to the first stage of its category if its stage was removed. */
export function resolveStage(list: PipelineStage[], kind: Stage, key?: string | null): PipelineStage {
  // A key is only trusted while its stage still has the deal's category (a sync may have changed the category).
  return (key && list.find((s) => s.key === key && s.kind === kind)) || list.find((s) => s.kind === kind) || { key: kind, label: STAGE_META[kind].label, color: STAGE_META[kind].color, kind };
}

/** Target of a move: a configured stage key, or a category (moves to that category's first stage). */
export function targetStage(list: PipelineStage[], target: string): PipelineStage | null {
  return list.find((s) => s.key === target) ?? (isStage(target) ? list.find((s) => s.kind === target) ?? null : null);
}

export const stageOrder = (list: PipelineStage[], key: string) => {
  const i = list.findIndex((s) => s.key === key);
  return i < 0 ? list.length : i;
};
