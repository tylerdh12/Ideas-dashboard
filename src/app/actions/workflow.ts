"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { parseDate } from "@/lib/import";
import { notifyMembers } from "@/lib/notify";
import { removeDriveCopies } from "@/lib/drive-sync";
import type { ActionState } from "./opportunity";

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>;
const opt = (max = 500) => z.string().trim().max(max).transform((v) => v || null).nullable().optional();
const page = (id: string) => revalidatePath(`/opportunities/${id}`);

// ---------- Sales follow-up (Carrie, Oct 13 / Dec 1) ----------

const Ack = z.object({
  status: z.enum(["NOT_SENT", "PENDING", "ACKNOWLEDGED", "DECLINED"]),
  by: opt(120),
  reason: opt(2000),
});

export async function setSalesAck(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole("EDITOR");
  const p = Ack.safeParse(form(fd));
  if (!p.success) return { error: "Check the form" };
  if (p.data.status === "DECLINED" && !p.data.reason) return { error: "Say why sales declined, so it can be reported." };
  const before = await db.opportunity.findUniqueOrThrow({ where: { id }, select: { salesAck: true, sentToSalesAt: true } });
  const now = new Date();
  await db.opportunity.update({
    where: { id },
    data: {
      salesAck: p.data.status,
      salesAckBy: p.data.status === "NOT_SENT" ? null : p.data.by,
      salesAckAt: ["ACKNOWLEDGED", "DECLINED"].includes(p.data.status) ? now : null,
      salesDeclineReason: p.data.status === "DECLINED" ? p.data.reason : null,
      sentToSalesAt: p.data.status === "NOT_SENT" ? null : (before.sentToSalesAt ?? now),
    },
  });
  await audit({ actorId: user.id, action: "sales.ack", entityType: "Opportunity", entityId: id, summary: `Sales follow-up: ${p.data.status.toLowerCase().replace("_", " ")}${p.data.by ? ` (${p.data.by})` : ""}`, changes: { salesAck: { from: before.salesAck, to: p.data.status } } });
  page(id);
  return { ok: true, message: "Saved" };
}

// ---------- Tasks (Oct 27: technical and pricing in parallel) ----------

const TaskIn = z.object({
  title: z.string().trim().min(2, "Name the task").max(200),
  ownerId: z.string().max(40).optional().transform((v) => v || null),
  dueDate: z.string().optional().transform((v) => parseDate(v)),
  notes: opt(2000),
});

export async function addTask(opportunityId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole("EDITOR");
  const p = TaskIn.safeParse(form(fd));
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Check the form" };
  const deal = await db.opportunity.findUniqueOrThrow({ where: { id: opportunityId }, select: { ideasId: true } });
  if (p.data.ownerId && !(await db.teamMember.findUnique({ where: { id: p.data.ownerId }, select: { id: true } }))) return { error: "Unknown owner" };
  await db.dealTask.create({ data: { ...p.data, opportunityId, createdById: user.id } });
  await db.opportunity.update({ where: { id: opportunityId }, data: { updatedAt: new Date() } });
  if (p.data.ownerId) await notifyMembers([p.data.ownerId], `New task on ${deal.ideasId}: ${p.data.title}`, `/opportunities/${opportunityId}?tab=tasks`, user.id);
  await audit({ actorId: user.id, action: "task.add", entityType: "Opportunity", entityId: opportunityId, summary: `Added task "${p.data.title}"` });
  page(opportunityId);
  revalidatePath("/tasks");
  return { ok: true, message: "Task added" };
}

export async function setTaskDone(taskId: string, done: boolean) {
  const user = await requireRole("EDITOR");
  const t = await db.dealTask.update({ where: { id: taskId }, data: { status: done ? "DONE" : "OPEN", doneAt: done ? new Date() : null } });
  await db.opportunity.update({ where: { id: t.opportunityId }, data: { updatedAt: new Date() } });
  await audit({ actorId: user.id, action: done ? "task.done" : "task.reopen", entityType: "Opportunity", entityId: t.opportunityId, summary: `${done ? "Finished" : "Reopened"} task "${t.title}"` });
  page(t.opportunityId);
  revalidatePath("/tasks");
}

export async function deleteTask(taskId: string) {
  const user = await requireRole("EDITOR");
  const t = await db.dealTask.delete({ where: { id: taskId } });
  await audit({ actorId: user.id, action: "task.delete", entityType: "Opportunity", entityId: t.opportunityId, summary: `Deleted task "${t.title}"` });
  page(t.opportunityId);
  revalidatePath("/tasks");
}

// ---------- Related opportunities (paired TSRs) ----------

const LinkIn = z.object({
  other: z.string().trim().min(3, "Enter the other IDEAS number").max(40),
  kind: z.enum(["PAIRED", "RELATED"]),
  mustWinTogether: z.string().optional().transform((v) => v === "on"),
  note: opt(500),
});

export async function linkOpportunity(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole("EDITOR");
  const p = LinkIn.safeParse(form(fd));
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Check the form" };
  const other = await db.opportunity.findFirst({ where: { OR: [{ ideasId: p.data.other.toUpperCase() }, { tsrNumber: p.data.other }] }, select: { id: true, ideasId: true } });
  if (!other) return { error: `${p.data.other} isn't in the dashboard yet.` };
  if (other.id === id) return { error: "That's this deal." };
  const [fromId, toId] = [id, other.id].sort();
  const exists = await db.opportunityLink.findUnique({ where: { fromId_toId: { fromId, toId } } });
  if (exists) return { error: "Already linked" };
  await db.opportunityLink.create({ data: { fromId, toId, kind: p.data.kind, mustWinTogether: p.data.mustWinTogether, note: p.data.note, createdById: user.id } });
  await audit({ actorId: user.id, action: "link.add", entityType: "Opportunity", entityId: id, summary: `Linked to ${other.ideasId} (${p.data.kind.toLowerCase()}${p.data.mustWinTogether ? ", must win together" : ""})` });
  page(id);
  page(other.id);
  return { ok: true, message: `Linked to ${other.ideasId}` };
}

export async function unlinkOpportunity(linkId: string) {
  const user = await requireRole("EDITOR");
  const l = await db.opportunityLink.delete({ where: { id: linkId } });
  await audit({ actorId: user.id, action: "link.remove", entityType: "Opportunity", entityId: l.fromId, summary: "Removed a link between deals" });
  page(l.fromId);
  page(l.toId);
}

// ---------- CUI and re-review ----------

export async function setDocumentCui(docId: string, cui: boolean) {
  const user = await requireRole("EDITOR");
  const d = await db.document.update({ where: { id: docId }, data: { cui } });
  if (cui) {
    await db.embedding.deleteMany({ where: { sourceType: "DOCUMENT", sourceId: docId } });
    await removeDriveCopies({ documentId: docId }, user.id);
  }
  await audit({ actorId: user.id, action: cui ? "document.cui" : "document.uncui", entityType: "Opportunity", entityId: d.opportunityId, summary: `${cui ? "Marked" : "Unmarked"} ${d.fileName} as CUI` });
  page(d.opportunityId);
}

export async function clearReReview(id: string) {
  const user = await requireRole("EDITOR");
  await db.opportunity.update({ where: { id }, data: { needsReReview: false, reReviewReason: null } });
  await audit({ actorId: user.id, action: "opportunity.rereviewed", entityType: "Opportunity", entityId: id, summary: "Looked at the amendment again; kept the decision" });
  page(id);
}

// ---------- AI intake details: a person applies what they agree with ----------

const Details = z.object({
  userAgency: z.string().max(120).nullable().optional(),
  location: z.object({ base: z.string().max(200).nullable(), city: z.string().max(120).nullable(), state: z.string().max(60).nullable(), clear: z.boolean() }).nullable().optional(),
  ownerName: z.string().max(120).nullable().optional(),
  lpta: z.boolean().nullable().optional(),
  eInvoicing: z.boolean().nullable().optional(),
  setAside: z.string().max(120).nullable().optional(),
});

export async function applyAiDetails(id: string, input: z.infer<typeof Details>): Promise<ActionState> {
  const user = await requireRole("EDITOR");
  const p = Details.parse(input);
  const data: Record<string, unknown> = {};
  if (p.userAgency) data.userAgency = p.userAgency;
  if (p.location) Object.assign(data, { locationBase: p.location.base, locationCity: p.location.city, locationState: p.location.state, locationNeedsReview: true });
  if (p.lpta != null) data.lpta = p.lpta;
  if (p.eInvoicing != null) data.eInvoicing = p.eInvoicing;
  if (p.setAside) data.setAside = p.setAside;
  if (Object.keys(data).length) {
    // Someone chose these values, so later syncs and amendments must not overwrite them.
    const cur = await db.opportunity.findUniqueOrThrow({ where: { id }, select: { lockedFields: true } });
    const applied = Object.keys(data).filter((k) => k !== "locationNeedsReview");
    data.lockedFields = [...new Set([...cur.lockedFields, ...applied])];
    await db.opportunity.update({ where: { id }, data });
  }
  let owner = "";
  if (p.ownerName) {
    const m = await db.teamMember.findFirst({ where: { name: p.ownerName, active: true } });
    if (m) {
      const has = await db.opportunityOwner.findFirst({ where: { opportunityId: id, teamMemberId: m.id } });
      if (!has) {
        const { setOwners } = await import("./opportunity");
        const cur = await db.opportunityOwner.findMany({ where: { opportunityId: id } });
        await setOwners(id, [...cur.map((c) => c.teamMemberId), m.id], cur.find((c) => c.isLead)?.teamMemberId ?? m.id);
        owner = m.name;
      }
    }
  }
  await audit({ actorId: user.id, action: "ai.details.apply", entityType: "Opportunity", entityId: id, summary: `Applied AI intake details: ${[...Object.keys(data).filter((k) => k !== "lockedFields" && k !== "locationNeedsReview"), owner && `owner ${owner}`].filter(Boolean).join(", ") || "nothing"}` });
  page(id);
  return { ok: true, message: "Applied. Locations are marked for review." };
}

// ---------- Notifications ----------

export async function markNotificationsRead() {
  const user = await requireRole("VIEWER", { readOnly: true });
  if (user.viewingAsBy) return; // viewing as someone: leave their notices unread
  await db.notification.updateMany({ where: { userId: user.id, readAt: null }, data: { readAt: new Date() } });
  revalidatePath("/notifications");
}
