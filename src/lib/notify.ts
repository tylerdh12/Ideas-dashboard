import "server-only";
import { db } from "./db";

/**
 * In-app notices, kept rare on purpose (Tyler, Dec 1): assignments, ownership changes, deletions and
 * re-opened no-bids. People see them under the bell; they also appear in the opt-in daily digest.
 */
export async function notifyMembers(teamMemberIds: string[], text: string, href?: string, exceptUserId?: string) {
  if (!teamMemberIds.length) return 0;
  const users = await db.user.findMany({ where: { teamMemberId: { in: teamMemberIds }, active: true, ...(exceptUserId ? { id: { not: exceptUserId } } : {}) }, select: { id: true } });
  if (!users.length) return 0;
  await db.notification.createMany({ data: users.map((u) => ({ userId: u.id, text: text.slice(0, 500), href })) });
  return users.length;
}

export async function notifyUsers(userIds: string[], text: string, href?: string) {
  if (!userIds.length) return 0;
  await db.notification.createMany({ data: userIds.map((userId) => ({ userId, text: text.slice(0, 500), href })) });
  return userIds.length;
}

export async function notifyAdmins(text: string, href?: string) {
  const admins = await db.user.findMany({ where: { active: true, role: { in: ["ADMIN", "DEVELOPER"] } }, select: { id: true } });
  return notifyUsers(admins.map((a) => a.id), text, href);
}
