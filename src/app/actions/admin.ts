"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { UserRole } from "@/generated/prisma/enums";
import { realUser, requireRole, ROLE_LABEL } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { type ImportResult, importRows } from "@/lib/import";
import { rateLimit } from "@/lib/rate-limit";
import { MAX_CSV_BYTES, parseCsv, syncFromTracker } from "@/lib/tracker-sync";

type Res<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/* ---------- Data import ---------- */

export async function importCsv(fd: FormData, dryRun: boolean): Promise<Res<{ result: ImportResult }>> {
  const user = await requireRole("ADMIN");
  if (!rateLimit(`import:${user.id}`, 20, 60_000)) return { ok: false, error: "Slow down a little" };
  const file = fd.get("file");
  if (!(file instanceof File) || !file.size) return { ok: false, error: "Choose a CSV file" };
  if (file.size > MAX_CSV_BYTES) return { ok: false, error: "File is larger than 5 MB" };
  if (!/\.(csv|txt)$/i.test(file.name)) return { ok: false, error: "Only .csv files" };
  const rows = parseCsv(await file.text());
  if (!rows.length) return { ok: false, error: "The file has no rows" };
  const result = await importRows(rows, { dryRun, source: "CSV", actorId: user.id, sourceLabel: `CSV upload: ${file.name.slice(0, 100)}` });
  if (!dryRun) {
    await audit({ actorId: user.id, action: "import.csv", entityType: "SyncRun", summary: `Imported ${file.name.slice(0, 100)}: ${result.created} new, ${result.updated} updated` });
    revalidatePath("/", "layout");
  }
  return { ok: true, result: { ...result, preview: result.preview.slice(0, 300) } };
}

export async function runTrackerSync(dryRun: boolean): Promise<Res<{ result: ImportResult }>> {
  const user = await requireRole("ADMIN");
  if (!rateLimit(`sync:${user.id}`, 10, 60_000)) return { ok: false, error: "Slow down a little" };
  try {
    const result = await syncFromTracker(user.id, dryRun);
    if (!dryRun) {
      await audit({ actorId: user.id, action: "import.tracker", entityType: "SyncRun", summary: `Synced tracker: ${result.created} new, ${result.updated} updated` });
      revalidatePath("/", "layout");
    }
    return { ok: true, result: { ...result, preview: result.preview.slice(0, 300) } };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/* ---------- Team members ---------- */

const Member = z.object({
  name: z.string().trim().min(1, "Enter a name").max(120),
  email: z.string().trim().toLowerCase().email("Enter a valid email").max(200).optional().or(z.literal("").transform(() => undefined)),
  capacity: z.coerce.number().int().min(1).max(200).default(15),
});

export async function saveMember(id: string | null, fd: FormData): Promise<Res> {
  const user = await requireRole("ADMIN");
  const p = Member.safeParse(Object.fromEntries(fd));
  if (!p.success) return { ok: false, error: p.error.issues[0].message };
  const data = { name: p.data.name, email: p.data.email ?? null, capacity: p.data.capacity };
  try {
    const m = id ? await db.teamMember.update({ where: { id }, data }) : await db.teamMember.create({ data });
    await audit({ actorId: user.id, action: id ? "team.update" : "team.create", entityType: "TeamMember", entityId: m.id, summary: `${id ? "Updated" : "Added"} team member ${m.name}` });
  } catch {
    return { ok: false, error: "A team member with that name or email already exists" };
  }
  revalidatePath("/admin/team");
  return { ok: true };
}

export async function setMemberActive(id: string, active: boolean) {
  const user = await requireRole("ADMIN");
  const m = await db.teamMember.update({ where: { id }, data: { active } });
  await audit({ actorId: user.id, action: active ? "team.activate" : "team.deactivate", entityType: "TeamMember", entityId: id, summary: `${active ? "Reactivated" : "Deactivated"} ${m.name}` });
  revalidatePath("/admin/team");
}

/** Maps an owner spelling from the tracker to a person (or "nobody"), and fixes deals that used it. */
export async function resolveAlias(aliasId: string, teamMemberId: string | null) {
  const user = await requireRole("ADMIN");
  const alias = await db.ownerAlias.update({ where: { id: aliasId }, data: { teamMemberId, meansUnassigned: teamMemberId === null } });
  if (teamMemberId) {
    const deals = await db.opportunity.findMany({ where: { ownerRaw: { contains: alias.raw, mode: "insensitive" }, NOT: { lockedFields: { has: "owners" } } }, select: { id: true } });
    for (const d of deals) {
      await db.opportunityOwner.upsert({
        where: { opportunityId_teamMemberId: { opportunityId: d.id, teamMemberId } },
        create: { opportunityId: d.id, teamMemberId, isLead: false }, update: {},
      });
    }
  }
  await audit({ actorId: user.id, action: "alias.resolve", entityType: "OwnerAlias", entityId: aliasId, summary: `Mapped owner text "${alias.raw.slice(0, 80)}" to ${teamMemberId ? "a team member" : "nobody"}` });
  revalidatePath("/admin/team");
}

/* ---------- Users and access ---------- */

const Invite = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email").max(200),
  name: z.string().trim().max(120).optional(),
  role: z.enum(["VIEWER", "EDITOR", "ADMIN", "DEVELOPER"]),
});

/** Only a developer can create or change a developer. */
const mayAssign = (actor: UserRole, role: UserRole) => role !== "DEVELOPER" || actor === "DEVELOPER";

/** Invite-only access: a person can sign in with SSO only once their email is here and active. */
export async function inviteUser(fd: FormData): Promise<Res> {
  const user = await requireRole("ADMIN");
  const p = Invite.safeParse(Object.fromEntries(fd));
  if (!p.success) return { ok: false, error: p.error.issues[0].message };
  if (!mayAssign(user.role, p.data.role)) return { ok: false, error: "Only a developer can add a developer" };
  const exists = await db.user.findUnique({ where: { email: p.data.email } });
  if (exists) return { ok: false, error: "That person already has access" };
  const u = await db.user.create({ data: { email: p.data.email, name: p.data.name || null, role: p.data.role } });
  await audit({ actorId: user.id, action: "user.invite", entityType: "User", entityId: u.id, summary: `Invited a user as ${p.data.role.toLowerCase()}` });
  revalidatePath("/admin/users");
  return { ok: true };
}

async function adminCountWithout(id: string) {
  return db.user.count({ where: { role: { in: ["ADMIN", "DEVELOPER"] }, active: true, id: { not: id } } });
}

export async function setUserRole(id: string, role: UserRole): Promise<Res> {
  const user = await requireRole("ADMIN");
  z.enum(["VIEWER", "EDITOR", "ADMIN", "DEVELOPER"]).parse(role);
  const before = await db.user.findUniqueOrThrow({ where: { id } });
  if (!mayAssign(user.role, role) || !mayAssign(user.role, before.role)) return { ok: false, error: "Only a developer can change a developer" };
  if (role !== "ADMIN" && role !== "DEVELOPER" && (await adminCountWithout(id)) === 0) return { ok: false, error: "There must be at least one admin" };
  await db.user.update({ where: { id }, data: { role } });
  await audit({ actorId: user.id, action: "user.role", entityType: "User", entityId: id, summary: `Changed role to ${role.toLowerCase()}`, changes: { role: { from: before.role, to: role } } });
  revalidatePath("/admin/users");
  return { ok: true };
}

export async function setUserActive(id: string, active: boolean): Promise<Res> {
  const user = await requireRole("ADMIN");
  if (!active && id === user.id) return { ok: false, error: "You can't deactivate yourself" };
  const target = await db.user.findUniqueOrThrow({ where: { id } });
  if (!mayAssign(user.role, target.role)) return { ok: false, error: "Only a developer can suspend a developer" };
  if (!active && (await adminCountWithout(id)) === 0) return { ok: false, error: "There must be at least one admin" };
  await db.user.update({ where: { id }, data: { active } });
  if (!active) await db.userIntegration.deleteMany({ where: { userId: id } });
  if (!active) await db.apiToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
  await audit({ actorId: user.id, action: active ? "user.activate" : "user.suspend", entityType: "User", entityId: id, summary: active ? "Restored access" : "Suspended access and revoked tokens" });
  revalidatePath("/admin/users");
  return { ok: true };
}

/* ---------- Background jobs ---------- */

export async function retryJob(id: string) {
  const user = await requireRole("ADMIN");
  await db.job.update({ where: { id }, data: { status: "QUEUED", attempts: 0, runAfter: new Date(), lastError: null } });
  await audit({ actorId: user.id, action: "job.retry", entityType: "Job", entityId: id, summary: "Retried a failed background job" });
  revalidatePath("/admin/storage");
}

/* ---------- Developer: view as ---------- */

export async function startViewAs(userId: string): Promise<Res> {
  const me = await realUser();
  if (!me || me.role !== "DEVELOPER") return { ok: false, error: "Only developers can view as another user" };
  const target = await db.user.findUnique({ where: { id: userId } });
  if (!target || target.id === me.id) return { ok: false, error: "Pick someone else" };
  await db.user.update({ where: { id: me.id }, data: { viewAsUserId: target.id } });
  await audit({ actorId: me.id, action: "viewas.start", entityType: "User", entityId: target.id, summary: `Started viewing the app as ${target.name ?? "a user"} (${ROLE_LABEL[target.role]}), read-only` });
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function stopViewAs() {
  const me = await realUser();
  if (!me?.viewAsUserId) return;
  await db.user.update({ where: { id: me.id }, data: { viewAsUserId: null } });
  await audit({ actorId: me.id, action: "viewas.stop", entityType: "User", entityId: me.viewAsUserId, summary: "Stopped viewing as another user" });
  revalidatePath("/", "layout");
}
