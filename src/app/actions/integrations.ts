"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { format } from "date-fns";
import { requireRole } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { rateLimit } from "@/lib/rate-limit";
import { ensureWorkspacesFolder, syncDocument } from "@/lib/drive-sync";
import { workspacesCalendar, workspacesDrive, workspacesGmail, workspacesIdentity, workspacesSlides, workspacesToken, WorkspacesError } from "@/lib/workspaces";
import { loadAllOpportunities } from "@/lib/data";
import { byAgency, winRate, coverageByOwner, sumValue, OPEN_STAGES } from "@/lib/metrics";
import type { ActionState } from "./opportunity";
import { DEFAULT_TEMPLATES, fillTemplate, parseRecipients } from "@/lib/templates";
import { money } from "@/lib/format";

const workspacesOn = () => Boolean(env.WORKSPACES_ACTIONS_URL);

async function tokenOrError(userId: string) {
  if (!workspacesOn()) throw new WorkspacesError("Google Workspace integration isn't set up on this server", 400);
  const t = await workspacesToken(userId);
  if (!t) throw new WorkspacesError("Add your Workspaces token in Profile → Integrations first", 400);
  return t;
}
const fail = (e: unknown): { error: string } => ({ error: e instanceof WorkspacesError ? e.message : "Something went wrong talking to Google. Try again." });

export async function saveWorkspacesToken(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole("VIEWER");
  const token = z.string().trim().min(16, "That doesn't look like a token").max(4000).safeParse(fd.get("token"));
  if (!token.success) return { error: token.error.issues[0].message };
  try {
    // Only store tokens that work and that belong to this person's own Google account.
    const email = await workspacesIdentity.email(token.data);
    if (email !== user.email.toLowerCase()) return { error: "That token belongs to a different Google account than yours" };
    await workspacesDrive.verify(token.data);
  } catch (e) {
    return fail(e);
  }
  await db.userIntegration.upsert({
    where: { userId_kind: { userId: user.id, kind: "WORKSPACES_DRIVE" } },
    create: { userId: user.id, kind: "WORKSPACES_DRIVE", tokenCipher: token.data, tokenLast4: token.data.slice(-4), verifiedAt: new Date() },
    update: { tokenCipher: token.data, tokenLast4: token.data.slice(-4), verifiedAt: new Date() },
  });
  await audit({ actorId: user.id, action: "integration.connect", entityType: "User", entityId: user.id, summary: "Connected Google Workspace (Workspaces token)" });
  revalidatePath("/profile");
  return { ok: true, message: "Connected" };
}

export async function removeWorkspacesToken() {
  const user = await requireRole("VIEWER");
  await db.userIntegration.deleteMany({ where: { userId: user.id, kind: "WORKSPACES_DRIVE" } });
  await db.user.update({ where: { id: user.id }, data: { digestOptIn: false, newNoticeEmail: false } });
  await audit({ actorId: user.id, action: "integration.disconnect", entityType: "User", entityId: user.id, summary: "Removed Workspaces token" });
  revalidatePath("/profile");
}

export async function setDigest(on: boolean) {
  const user = await requireRole("VIEWER");
  if (on) await tokenOrError(user.id);
  await db.user.update({ where: { id: user.id }, data: { digestOptIn: on } });
  revalidatePath("/profile");
}

/** Opt-in: email me when a new IDEAS notice comes in (Carrie, Aug 5). Sent from my own Gmail to me only. */
export async function setNewNoticeEmail(on: boolean) {
  const user = await requireRole("VIEWER");
  if (on) await tokenOrError(user.id);
  await db.user.update({ where: { id: user.id }, data: { newNoticeEmail: on } });
  revalidatePath("/profile");
}

export async function linkTeamMember(teamMemberId: string | null) {
  const user = await requireRole("VIEWER");
  if (teamMemberId) await db.teamMember.findUniqueOrThrow({ where: { id: teamMemberId } });
  await db.user.update({ where: { id: user.id }, data: { teamMemberId } });
  revalidatePath("/profile");
}

/** Retry / do the Drive copy of one document with the current user's own token. */
export async function copyDocumentToDrive(documentId: string): Promise<ActionState> {
  const user = await requireRole("EDITOR");
  try {
    await tokenOrError(user.id);
    await db.document.update({ where: { id: documentId }, data: { driveError: null } });
    await syncDocument(documentId, user.id);
    const d = await db.document.findUniqueOrThrow({ where: { id: documentId } });
    revalidatePath(`/opportunities/${d.opportunityId}`);
    return d.driveError ? { error: d.driveError } : { ok: true, message: "Copied to Drive" };
  } catch (e) {
    return fail(e);
  }
}

export async function openDriveFolder(opportunityId: string): Promise<ActionState & { url?: string }> {
  const user = await requireRole("EDITOR");
  try {
    const f = await ensureWorkspacesFolder(opportunityId, await tokenOrError(user.id));
    revalidatePath(`/opportunities/${opportunityId}`);
    return { ok: true, url: f.url ?? undefined };
  } catch (e) {
    return fail(e);
  }
}

/** Saves an AI capture outline (or any text) as a Google Doc in the deal's folder. */
export async function saveTextToDrive(opportunityId: string, title: string, content: string): Promise<ActionState & { url?: string }> {
  const user = await requireRole("EDITOR");
  if (!rateLimit(`drive-doc:${user.id}`, 20, 60_000)) return { error: "Slow down a little and try again" };
  const t = z.string().trim().min(1).max(200).parse(title);
  const c = z.string().max(500_000).parse(content);
  try {
    const token = await tokenOrError(user.id);
    const folder = await ensureWorkspacesFolder(opportunityId, token);
    const doc = await workspacesDrive.createDoc(token, t, c, folder.id);
    await audit({ actorId: user.id, action: "drive.doc", entityType: "Opportunity", entityId: opportunityId, summary: `Saved "${t}" to Google Drive` });
    return { ok: true, url: doc.url };
  } catch (e) {
    return fail(e);
  }
}

/** Response deadline -> a 30-minute reminder block on the user's own calendar, 9 AM the day it's due. Kept in sync on re-click. */
export async function addDeadlineToCalendar(opportunityId: string): Promise<ActionState> {
  const user = await requireRole("VIEWER");
  const deal = await db.opportunity.findUniqueOrThrow({ where: { id: opportunityId }, select: { ideasId: true, title: true, dueDate: true } });
  if (!deal.dueDate) return { error: "This deal has no due date yet" };
  try {
    const token = await tokenOrError(user.id);
    const day = format(deal.dueDate, "yyyy-MM-dd");
    const start = `${day}T09:00:00${format(deal.dueDate, "xxx")}`;
    const end = `${day}T09:30:00${format(deal.dueDate, "xxx")}`;
    const ev = {
      summary: `Due: ${deal.ideasId} ${deal.title}`.slice(0, 250),
      start, end,
      description: `IDEAS response due.${env.APP_URL ? `\n${env.APP_URL}/opportunities/${opportunityId}` : ""}`,
    };
    const existing = await db.calendarLink.findUnique({ where: { userId_opportunityId: { userId: user.id, opportunityId } } });
    if (existing) {
      await workspacesCalendar.update(token, existing.eventId, ev);
      await db.calendarLink.update({ where: { id: existing.id }, data: { dueAt: deal.dueDate } });
      return { ok: true, message: "Calendar event updated" };
    }
    const created = await workspacesCalendar.create(token, ev);
    await db.calendarLink.create({ data: { userId: user.id, opportunityId, eventId: created.id, dueAt: deal.dueDate } });
    return { ok: true, message: "Added to your calendar" };
  } catch (e) {
    return fail(e);
  }
}

/** Win/loss + coverage readout as a Google Slides deck in the user's Drive. Numbers come from the same metrics module as the screens. */
export async function exportReportToSlides(): Promise<ActionState & { url?: string }> {
  const user = await requireRole("VIEWER");
  if (!rateLimit(`slides:${user.id}`, 5, 60_000)) return { error: "Slow down a little and try again" };
  try {
    const token = await tokenOrError(user.id);
    const rows = await loadAllOpportunities();
    const members = await db.teamMember.findMany({ where: { active: true }, select: { id: true, name: true, capacity: true } });
    const wr = winRate(rows);
    const open = rows.filter((r) => OPEN_STAGES.includes(r.stage));
    const ov = sumValue(open);
    const cov = coverageByOwner(rows, members).filter((c) => c.active).slice(0, 12);
    const ag = byAgency(rows).filter((a) => a.won + a.lost).slice(0, 10);
    const reasons = rows.filter((r) => (r.stage === "WON" || r.stage === "LOST") && r.outcomeReason).slice(0, 8);
    const usd = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact" }).format(n);

    const deck = await workspacesSlides.create(token, `IDEAS pipeline readout ${format(new Date(), "yyyy-MM-dd")}`);
    const add = (title: string, body: string, layout?: "TITLE" | "TITLE_AND_BODY") => workspacesSlides.addSlide(token, deck.id, title, body, layout);
    await add("IDEAS pipeline readout", `Generated ${format(new Date(), "MMMM d, yyyy")} from the IDEAS Dashboard`, "TITLE");
    await add("Headline numbers", [
      `Win rate: ${wr.rate == null ? "no decided deals yet" : `${Math.round(wr.rate * 100)}% (${wr.won} won of ${wr.decided} decided)`}`,
      `Open pipeline: ${usd(ov.total)} across ${ov.count} deals (${ov.known} have a value)`,
      `Active deals with no owner: ${cov.find((c) => c.id === "unassigned")?.active ?? 0}`,
    ].join("\n"));
    await add("Who is covering what", cov.map((c) => `${c.name}: ${c.active} active${c.capacity ? ` of ${c.capacity}` : ""}, ${c.due14} due in 14 days`).join("\n") || "No active deals");
    await add("Win / loss by agency", ag.map((a) => `${a.name}: ${a.won} won, ${a.lost} lost`).join("\n") || "No decided deals yet");
    await add("Why we won or lost", reasons.map((r) => `${r.stage === "WON" ? "Won" : "Lost"}: ${r.title.slice(0, 60)} (${(r.outcomeReason ?? "").slice(0, 120)})`).join("\n") || "No outcome reasons recorded yet");
    await audit({ actorId: user.id, action: "report.slides", entityType: "Report", summary: "Exported pipeline readout to Google Slides" });
    return { ok: true, url: deck.url ?? `https://docs.google.com/presentation/d/${deck.id}/edit` };
  } catch (e) {
    return fail(e);
  }
}


/** Bid/no-bid review: a Meet meeting on the user's calendar with the deal's owners invited. The user picks the time and confirms. */
export async function scheduleReview(opportunityId: string, _: ActionState, fd: FormData): Promise<ActionState & { url?: string }> {
  const user = await requireRole("EDITOR");
  const p = z.object({ start: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/), minutes: z.coerce.number().int().min(15).max(180), tz: z.string().regex(/^[+-]\d{2}:\d{2}$/) }).safeParse(Object.fromEntries(fd));
  if (!p.success) return { error: "Pick a date and time" };
  const deal = await db.opportunity.findUniqueOrThrow({ where: { id: opportunityId }, include: { owners: { include: { teamMember: true } } } });
  const attendees = deal.owners.map((o) => o.teamMember.email).filter((e): e is string => !!e);
  const start = new Date(`${p.data.start}:00${p.data.tz}`);
  const end = new Date(+start + p.data.minutes * 60_000);
  const iso = (d: Date) => `${format(d, "yyyy-MM-dd'T'HH:mm:ss")}${p.data.tz}`;
  try {
    const token = await tokenOrError(user.id);
    const r = await (await import("@/lib/workspaces")).workspacesMeet.schedule(token, {
      title: `Bid / no-bid: ${deal.ideasId} ${deal.title}`.slice(0, 250), start: iso(start), end: iso(end), attendees,
      description: `Go/no-go review.${env.APP_URL ? `\n${env.APP_URL}/opportunities/${deal.id}` : ""}`,
    });
    await audit({ actorId: user.id, action: "meet.schedule", entityType: "Opportunity", entityId: deal.id, summary: `Scheduled bid/no-bid review with ${attendees.length} owner(s)` });
    return { ok: true, message: `Scheduled${attendees.length ? ` and invited ${attendees.length} owner(s)` : ""}`, url: r.url ?? undefined };
  } catch (e) {
    return fail(e);
  }
}

export async function findMeetingNotes(opportunityId: string) {
  const user = await requireRole("EDITOR");
  const deal = await db.opportunity.findUniqueOrThrow({ where: { id: opportunityId }, select: { ideasId: true } });
  try {
    const token = await tokenOrError(user.id);
    return { ok: true as const, notes: await (await import("@/lib/workspaces")).workspacesGemini.listNotes(token, deal.ideasId) };
  } catch (e) {
    return { ok: false as const, error: fail(e).error };
  }
}

/** Copies a Gemini meeting-notes doc into the deal as a note (stored encrypted like every note). */
export async function importMeetingNotes(opportunityId: string, fileId: string, name: string): Promise<ActionState> {
  const user = await requireRole("EDITOR");
  const id = z.string().min(5).max(200).regex(/^[A-Za-z0-9_-]+$/).parse(fileId);
  try {
    const token = await tokenOrError(user.id);
    const text = (await (await import("@/lib/workspaces")).workspacesGemini.noteContent(token, id)).slice(0, 10_000);
    if (!text.trim()) return { error: "That notes doc is empty" };
    await db.note.create({ data: { opportunityId, authorId: user.id, body: `Meeting notes: ${z.string().max(200).parse(name)}\n\n${text}` } });
    await audit({ actorId: user.id, action: "note.import", entityType: "Opportunity", entityId: opportunityId, summary: "Imported Gemini meeting notes" });
    revalidatePath(`/opportunities/${opportunityId}`);
    return { ok: true, message: "Notes added to the deal" };
  } catch (e) {
    return fail(e);
  }
}

/**
 * Hand-off email to Sales or Contracts (Jul 10). Created as a draft in the person's own Gmail so they
 * review and send it themselves. Only the deal's ID, title, agency, dates, value and owners go in it.
 */
export async function draftHandoff(opportunityId: string, templateKey: string): Promise<ActionState & { url?: string }> {
  const user = await requireRole("EDITOR");
  if (!rateLimit(`handoff:${user.id}`, 10, 60_000)) return { error: "Too many drafts. Wait a minute." };
  const tpl = (await db.emailTemplate.findUnique({ where: { key: templateKey } })) ?? DEFAULT_TEMPLATES.find((t) => t.key === templateKey);
  if (!tpl) return { error: "Unknown template" };
  const to = parseRecipients([tpl.to, tpl.cc].filter(Boolean).join(","));
  if (!to || !to.length) return { error: `Set the recipients for "${tpl.name}" in Admin > Email templates first.` };
  try {
    const token = await tokenOrError(user.id);
    const d = await db.opportunity.findUniqueOrThrow({ where: { id: opportunityId }, include: { agency: true, owners: { include: { teamMember: true } } } });
    const day = (x: Date | null) => (x ? x.toISOString().slice(0, 10) : "");
    const vars = {
      ideasId: d.ideasId, title: d.title, agency: d.agency?.name ?? "", userAgency: d.userAgency ?? "", dueDate: day(d.dueDate), internalDueDate: day(d.internalDueDate),
      value: d.estimatedValue == null ? "" : money(Number(d.estimatedValue)), owners: d.owners.map((o) => o.teamMember.name).join(", "),
      link: env.APP_URL ? `${env.APP_URL}/opportunities/${d.id}` : "", crmOpportunityId: d.crmOpportunityId ?? "", senderName: user.name ?? user.email,
    };
    await workspacesGmail.draft(token, to.join(", "), fillTemplate(tpl.subject, vars), fillTemplate(tpl.body, vars));
    if (tpl.marksSentToSales && d.salesAck === "NOT_SENT") await db.opportunity.update({ where: { id: d.id }, data: { salesAck: "PENDING", sentToSalesAt: new Date() } });
    await audit({ actorId: user.id, action: "handoff.draft", entityType: "Opportunity", entityId: d.id, summary: `Drafted "${tpl.name}" email to ${to.length} recipient(s)` });
    revalidatePath(`/opportunities/${d.id}`);
    return { ok: true, message: "Draft created in your Gmail. Review and send it from there.", url: "https://mail.google.com/mail/u/0/#drafts" };
  } catch (e) {
    return fail(e);
  }
}
