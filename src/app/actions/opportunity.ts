"use server";

import { revalidatePath } from "next/cache";
import { queueIndex } from "@/lib/semantic";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { Stage } from "@/generated/prisma/enums";
import { requireRole } from "@/lib/auth";
import { audit, diff } from "@/lib/audit";
import { db } from "@/lib/db";
import { parseDate, parseMoney } from "@/lib/import";
import { resolveStage, targetStage } from "@/lib/stages";
import { getNoBidOptions, getPipeline } from "@/lib/pipeline";
import { ingestDocument, removeDocument, UploadError } from "@/lib/documents";
import { parseIdeasId } from "@/lib/ideas-id";
import { findParent, recordAmendment } from "@/lib/amendments";
import { notifyMembers } from "@/lib/notify";
import { bumpCounter } from "@/lib/settings";
import { queueBidFolders } from "@/lib/workflow-jobs";
import { removeDriveCopies } from "@/lib/drive-sync";

export type ActionState = { ok?: boolean; error?: string; message?: string } | undefined;

const opt = (max = 500) => z.string().trim().max(max).transform((v) => v || null).nullable().optional();
const DealFields = z.object({
  ideasId: z.string().trim().min(3, "IDEAS ID is required").max(40).regex(/^[A-Za-z0-9-]+$/, "Letters, numbers and dashes only"),
  title: z.string().trim().min(2, "Title is required").max(300),
  tsrNumber: opt(60),
  description: opt(20_000),
  agency: opt(120),
  contractingOffice: opt(200),
  estimatedValue: z.string().optional().transform((v) => parseMoney(v)),
  dueDate: z.string().optional().transform((v) => parseDate(v)),
  closeDate: z.string().optional().transform((v) => parseDate(v)),
  psmEmail: z.string().trim().max(200).optional().transform((v) => v || null).refine((v) => !v || /^[^@\s]+@[^@\s]+$/.test(v), "Not an email address"),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", ""]).optional().transform((v) => (v ? v : null)),
  probability: z.string().optional().transform((v) => (v ? Math.max(0, Math.min(100, parseInt(v, 10))) : null)).refine((v) => v === null || Number.isFinite(v)),
  incumbent: opt(200),
  contractVehicle: opt(120),
  setAside: opt(120),
  competitors: opt(2000),
  bidStrategy: opt(10_000),
  internalNotes: opt(10_000),
  crmOpportunityId: opt(60),
  engagementScriptId: opt(60),
  solicitationPhase: z.enum(["RFI", "DRAFT", "FINAL", "NEGOTIATION", "EVALUATION", ""]).optional().transform((v) => (v ? v : null)),
  rfpReleaseDate: z.string().optional().transform((v) => parseDate(v)),
  issuedDate: z.string().optional().transform((v) => parseDate(v)),
  internalDueDate: z.string().optional().transform((v) => parseDate(v)),
  legalReviewDate: z.string().optional().transform((v) => parseDate(v)),
  userAgency: opt(120),
  account: opt(120),
  locationBase: opt(200),
  locationCity: opt(120),
  locationState: opt(60),
  lpta: z.string().optional().transform((v) => v === "on"),
  eInvoicing: z.string().optional().transform((v) => v === "on"),
  containsCui: z.string().optional().transform((v) => v === "on"),
  locationNeedsReview: z.string().optional().transform((v) => v === "on"),
  taskAccepted: z.string().optional().transform((v) => v === "on"),
  taskAcceptedBy: opt(120),
});

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>;
const firstError = (e: z.ZodError) => e.issues[0]?.message ?? "Check the form";

async function agencyId(name: string | null | undefined) {
  if (!name) return null;
  return (await db.agency.upsert({ where: { name }, create: { name }, update: {} })).id;
}

/** As-you-type check (Carrie): says whether a number is already tracked, or is an amendment of a tracked deal. */
export async function checkDuplicate(ideasId: string): Promise<{ kind: "duplicate" | "amendment" | "known-amendment"; id: string; title: string } | null> {
  await requireRole("VIEWER");
  const id = z.string().trim().max(40).parse(ideasId).toUpperCase();
  if (id.length < 3) return null;
  const exact = await db.opportunity.findUnique({ where: { ideasId: id }, select: { id: true, title: true } });
  if (exact) return { kind: "duplicate", ...exact };
  if (!parseIdeasId(id).amendment) return null;
  const known = await db.amendment.findUnique({ where: { ideasId: id }, select: { opportunity: { select: { id: true, title: true } } } });
  if (known) return { kind: "known-amendment", ...known.opportunity };
  const parent = await findParent(id);
  return parent ? { kind: "amendment", id: parent.id, title: parent.title } : null;
}

export async function createOpportunity(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole("EDITOR");
  const parsed = DealFields.safeParse(form(fd));
  if (!parsed.success) return { error: firstError(parsed.error) };
  const { agency, ...d } = parsed.data;
  d.ideasId = d.ideasId.toUpperCase();
  const dup = await db.opportunity.findUnique({ where: { ideasId: d.ideasId }, select: { id: true } });
  if (dup) { await bumpCounter("duplicatesSuppressed"); return { error: `${d.ideasId} is already in the dashboard.` }; }
  // An amendment number goes onto its parent deal instead of becoming a deal of its own.
  if (parseIdeasId(d.ideasId).amendment) {
    const parent = await findParent(d.ideasId);
    if (parent) {
      const r = await recordAmendment({ parentId: parent.id, ideasId: d.ideasId, userId: user.id, fields: d });
      if (r.status === "unchanged") { await bumpCounter("duplicatesSuppressed"); return { error: `${d.ideasId} is already recorded as an amendment.` }; }
      redirect(`/opportunities/${parent.id}?tab=amendments`);
    }
  }
  // Parent not tracked yet: create it under its base number and record the amendment on it.
  const { base, amendment } = parseIdeasId(d.ideasId);
  const amendmentId = amendment ? d.ideasId : null;
  if (amendmentId) {
    d.ideasId = base;
    if (await db.opportunity.findUnique({ where: { ideasId: base }, select: { id: true } })) return { error: `${base} is already in the dashboard.` };
  }
  const created = await db.opportunity.create({
    data: { ...d, agencyId: await agencyId(agency), source: "MANUAL", triagedAt: new Date(), triagedById: user.id, stageChanges: { create: { toStage: "NEW", changedById: user.id } } },
  });
  await audit({ actorId: user.id, action: "opportunity.create", entityType: "Opportunity", entityId: created.id, summary: `Created ${d.ideasId}` });
  if (amendmentId) await recordAmendment({ parentId: created.id, ideasId: amendmentId, userId: user.id, fields: {} });
  await queueIndex(created.id, user.id);
  redirect(`/opportunities/${created.id}`);
}

export async function updateOpportunity(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole("EDITOR");
  const parsed = DealFields.safeParse(form(fd));
  if (!parsed.success) return { error: firstError(parsed.error) };
  const before = await db.opportunity.findUniqueOrThrow({ where: { id }, include: { agency: true } });
  const { agency, ideasId, ...d } = parsed.data;
  if (ideasId !== before.ideasId) {
    const clash = await db.opportunity.findUnique({ where: { ideasId }, select: { id: true } });
    if (clash) return { error: `${ideasId} belongs to another deal` };
  }
  const plain = { ...d, ideasId, estimatedValue: d.estimatedValue };
  const beforePlain = { ...before, estimatedValue: before.estimatedValue == null ? null : Number(before.estimatedValue) } as Record<string, unknown>;
  const changes = diff(beforePlain, plain as Record<string, unknown>);
  if ((agency ?? null) !== (before.agency?.name ?? null)) changes.agency = { from: before.agency?.name ?? null, to: agency ?? null };
  if (!Object.keys(changes).length) return { ok: true, message: "No changes" };
  // Edited fields become "locked": tracker syncs and re-captures won't overwrite them.
  const locked = [...new Set([...before.lockedFields, ...Object.keys(changes)])];
  await db.opportunity.update({
    where: { id },
    data: { ...plain, agencyId: await agencyId(agency), lockedFields: locked, ...(d.taskAccepted && !before.taskAccepted ? { taskAcceptedAt: new Date() } : {}) },
  });
  let cuiNote = "";
  if (d.containsCui && !before.containsCui) {
    await db.embedding.deleteMany({ where: { opportunityId: id } });
    const left = await removeDriveCopies({ opportunityId: id }, user.id);
    if (left) cuiNote = ` ${left} Drive ${left === 1 ? "copy" : "copies"} could not be removed; delete ${left === 1 ? "it" : "them"} from the deal's Drive folder.`;
  }
  // Encrypted fields are recorded as "changed" without their contents.
  const redacted = Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, ["description", "internalNotes", "bidStrategy", "competitors", "psmEmail", "incumbent"].includes(k) ? { from: "(redacted)", to: "(redacted)" } : v]));
  await audit({ actorId: user.id, action: "opportunity.update", entityType: "Opportunity", entityId: id, summary: `Edited ${Object.keys(changes).join(", ")}`, changes: redacted });
  await queueIndex(id, user.id);
  revalidatePath(`/opportunities/${id}`);
  return { ok: true, message: `Saved.${cuiNote}` };
}

/** Moves a deal to a configured stage (by key) or to the first stage of a category (e.g. "WON"). */
export async function moveStage(id: string, target: Stage | string) {
  const user = await requireRole("EDITOR");
  const list = await getPipeline();
  const to = targetStage(list, target);
  if (!to) throw new Error("Bad stage");
  const before = await db.opportunity.findUniqueOrThrow({ where: { id }, select: { stage: true, stageKey: true, ideasId: true, submittedAt: true, lockedFields: true } });
  const from = resolveStage(list, before.stage, before.stageKey);
  if (from.key === to.key && before.stage === to.kind) return;
  const stage = to.kind;
  const now = new Date();
  await db.opportunity.update({
    where: { id },
    data: {
      stage,
      stageKey: to.key,
      submittedAt: stage === "SUBMITTED" && !before.submittedAt ? now : undefined,
      decidedAt: (stage === "WON" || stage === "LOST") && before.stage !== stage ? now : undefined,
      lockedFields: [...new Set([...before.lockedFields, "stage"])],
      stageChanges: { create: { fromStage: before.stage, toStage: stage, fromKey: from.key, toKey: to.key, changedById: user.id } },
    },
  });
  await audit({ actorId: user.id, action: "opportunity.stage", entityType: "Opportunity", entityId: id, summary: `${before.ideasId}: ${from.label} → ${to.label}`, changes: { stage: { from: from.label, to: to.label } } });
  revalidatePath("/pipeline");
  revalidatePath(`/opportunities/${id}`);
}

export async function setOwners(id: string, memberIds: string[], leadId: string | null) {
  const user = await requireRole("EDITOR");
  const ids = z.array(z.string().max(40)).max(10).parse(memberIds);
  const valid = await db.teamMember.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
  const before = await db.opportunity.findUniqueOrThrow({ where: { id }, select: { lockedFields: true, owners: { include: { teamMember: true } } } });
  await db.$transaction([
    db.opportunityOwner.deleteMany({ where: { opportunityId: id } }),
    db.opportunityOwner.createMany({ data: valid.map((m, i) => ({ opportunityId: id, teamMemberId: m.id, isLead: leadId ? m.id === leadId : i === 0 })) }),
    db.opportunity.update({ where: { id }, data: { lockedFields: [...new Set([...before.lockedFields, "owners"])] } }),
  ]);
  const beforeIds = new Set(before.owners.map((o) => o.teamMemberId));
  const added = valid.filter((m) => !beforeIds.has(m.id)).map((m) => m.id);
  const removed = before.owners.filter((o) => !ids.includes(o.teamMemberId)).map((o) => o.teamMemberId);
  const deal = await db.opportunity.findUniqueOrThrow({ where: { id }, select: { ideasId: true, title: true } });
  await notifyMembers(added, `You were assigned ${deal.ideasId}: ${deal.title}`, `/opportunities/${id}`, user.id);
  await notifyMembers(removed, `${deal.ideasId} was reassigned to ${valid.map((m) => m.name).join(", ") || "nobody"}`, `/opportunities/${id}`, user.id);
  await audit({
    actorId: user.id, action: "opportunity.owners", entityType: "Opportunity", entityId: id, summary: `Owners set to ${valid.map((m) => m.name).join(", ") || "nobody"}`,
    changes: { owners: { from: before.owners.map((o) => o.teamMember.name), to: valid.map((m) => m.name) } },
  });
  revalidatePath(`/opportunities/${id}`);
}

const Score = z.string().optional().transform((v) => (v ? parseInt(v, 10) : null)).refine((v) => v === null || (v >= 1 && v <= 5), "Scores are 1 to 5");
const Scorecard = z.object({
  scoreCustomer: Score, scoreTechnical: Score, scoreCompetitive: Score, scorePrice: Score, scoreCapacity: Score,
  decision: z.enum(["UNDECIDED", "PURSUE", "NO_BID"]),
  decisionRationale: opt(5000),
  noBidOther: opt(1000),
});

export async function saveScorecard(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole("EDITOR");
  const p = Scorecard.safeParse(form(fd));
  if (!p.success) return { error: firstError(p.error) };
  const before = await db.opportunity.findUniqueOrThrow({ where: { id } });
  const decisionChanged = p.data.decision !== before.decision;
  const allowed = new Set([...(await getNoBidOptions()).filter((r) => r.active).map((r) => r.key), ...before.noBidReasons]);
  const reasons = [...new Set(fd.getAll("noBidReasons").map(String).filter((r) => allowed.has(r)))];
  if (p.data.decision === "NO_BID") {
    if (!reasons.length) return { error: "Pick at least one no-bid reason." };
    if (reasons.includes("OTHER") && !p.data.noBidOther) return { error: "Say what the other reason is." };
  } else if (p.data.decision === "PURSUE" && !p.data.decisionRationale) return { error: "Add a sentence on why, so the team can learn from it later." };
  const reversed = decisionChanged && before.decision === "PURSUE" && p.data.decision === "NO_BID";
  await db.opportunity.update({
    where: { id },
    data: {
      ...p.data,
      noBidReasons: p.data.decision === "NO_BID" ? reasons : [],
      noBidOther: p.data.decision === "NO_BID" && reasons.includes("OTHER") ? p.data.noBidOther : null,
      ...(decisionChanged ? { decisionAt: new Date(), decisionById: user.id, needsReReview: false, reReviewReason: null } : {}),
      ...(reversed ? { reversedToNoBid: true, reversedAt: new Date() } : {}),
    },
  });
  if (decisionChanged && p.data.decision === "PURSUE") await queueBidFolders(id, user.id);
  if (decisionChanged && p.data.decision === "NO_BID" && !["WON", "LOST", "ARCHIVED"].includes(before.stage)) await moveStage(id, "ARCHIVED");
  const { decisionRationale: _r, noBidOther: _o, ...scored } = p.data;
  void _r; void _o;
  await audit({ actorId: user.id, action: "opportunity.scorecard", entityType: "Opportunity", entityId: id, summary: `Scorecard saved${decisionChanged ? `, decision ${p.data.decision}` : ""}`, changes: diff(before as unknown as Record<string, unknown>, scored) });
  revalidatePath(`/opportunities/${id}`);
  return { ok: true, message: "Saved" };
}

const Outcome = z.object({
  result: z.enum(["WON", "LOST"]),
  outcomeReason: z.string().trim().min(3, "Say briefly why we won or lost").max(5000),
  awardedTo: opt(200),
  awardValue: z.string().optional().transform((v) => parseMoney(v)),
  lessonsLearned: opt(10_000),
});

export async function recordOutcome(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole("EDITOR");
  const p = Outcome.safeParse(form(fd));
  if (!p.success) return { error: firstError(p.error) };
  const { result, ...rest } = p.data;
  await db.opportunity.update({ where: { id }, data: rest });
  await moveStage(id, result);
  await audit({ actorId: user.id, action: "opportunity.outcome", entityType: "Opportunity", entityId: id, summary: `Recorded ${result.toLowerCase()}${rest.awardedTo ? ` (awarded to ${rest.awardedTo})` : ""}` });
  revalidatePath(`/opportunities/${id}`);
  return { ok: true, message: "Outcome recorded" };
}

export async function addNote(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole("EDITOR");
  const body = z.string().trim().min(1).max(10_000).safeParse(fd.get("body"));
  if (!body.success) return { error: "Write something first" };
  await db.note.create({ data: { opportunityId: id, authorId: user.id, body: body.data } });
  await db.opportunity.update({ where: { id }, data: { updatedAt: new Date() } });
  await audit({ actorId: user.id, action: "note.add", entityType: "Opportunity", entityId: id, summary: "Added a note" });
  await queueIndex(id, user.id);
  revalidatePath(`/opportunities/${id}`);
  return { ok: true };
}

/** Intake queue: keep (optionally assign) or archive a newly captured notice. */
export async function triage(id: string, action: "keep" | "archive", ownerId?: string) {
  const user = await requireRole("EDITOR");
  await db.opportunity.update({ where: { id }, data: { triagedAt: new Date(), triagedById: user.id } });
  if (action === "archive") await moveStage(id, "ARCHIVED");
  else {
    await moveStage(id, "UNDER_REVIEW");
    if (ownerId) await setOwners(id, [ownerId], ownerId);
  }
  await audit({ actorId: user.id, action: "intake.triage", entityType: "Opportunity", entityId: id, summary: action === "archive" ? "Passed on this notice" : "Kept for review" });
  revalidatePath("/intake");
}

export async function uploadDocuments(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole("EDITOR");
  const files = fd.getAll("files").filter((f): f is File => f instanceof File && f.size > 0).slice(0, 20);
  if (!files.length) return { error: "Choose at least one file" };
  const problems: string[] = [];
  let saved = 0;
  for (const f of files) {
    try {
      const r = await ingestDocument({ opportunityId: id, fileName: f.name, bytes: Buffer.from(await f.arrayBuffer()), userId: user.id, cui: fd.get("cui") === "on" });
      if (!r.duplicate) saved++;
    } catch (e) {
      problems.push(`${f.name}: ${e instanceof UploadError ? e.message : "upload failed"}`);
      if (!(e instanceof UploadError)) console.error(e);
    }
  }
  if (saved) await queueIndex(id, user.id);
  revalidatePath(`/opportunities/${id}`);
  return problems.length ? { error: `${saved} saved. ${problems.join("; ")}` } : { ok: true, message: `${saved} saved` };
}

export async function deleteDocument(docId: string) {
  const user = await requireRole("EDITOR");
  const d = await db.document.findUniqueOrThrow({ where: { id: docId }, select: { opportunityId: true } });
  await removeDocument(docId, user.id);
  revalidatePath(`/opportunities/${d.opportunityId}`);
}

