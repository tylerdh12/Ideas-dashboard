import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import type { UserRole } from "@/generated/prisma/enums";
import { db } from "./db";
import { env } from "./env";
import { workspacesIdentity, WorkspacesError } from "./workspaces";

export const ROLE_LABEL: Record<UserRole, string> = { DEVELOPER: "Developer", ADMIN: "Admin", EDITOR: "User", VIEWER: "Read-only" };
const RANK: Record<UserRole, number> = { VIEWER: 0, EDITOR: 1, ADMIN: 2, DEVELOPER: 3 };

export function can(role: UserRole | undefined, min: UserRole) {
  return !!role && RANK[role] >= RANK[min];
}

/** How long a Workspaces sign-in survives when Google can't be reached to re-check it. */
const GRACE_MS = 60 * 60_000;
const inflight = new Map<string, Promise<boolean>>();

/**
 * Re-checks a Workspaces sign-in: the saved token must still work and still belong to this email.
 * Revoked token or a different account → the integration is removed and the session ends.
 */
async function workspacesStillValid(userId: string, email: string): Promise<boolean> {
  const integ = await db.userIntegration.findUnique({ where: { userId_kind: { userId, kind: "WORKSPACES_DRIVE" } } });
  if (!integ?.tokenCipher) return false;
  const age = Date.now() - +(integ.verifiedAt ?? 0);
  if (age < env.AUTH_REVERIFY_MINUTES * 60_000) return true;
  let p = inflight.get(userId);
  if (!p) {
    p = (async () => {
      try {
        const seen = await workspacesIdentity.email(integ.tokenCipher!);
        if (seen !== email) throw new WorkspacesError("Token now belongs to a different account", 403);
        await db.userIntegration.update({ where: { id: integ.id }, data: { verifiedAt: new Date() } });
        return true;
      } catch (e) {
        const definite = e instanceof WorkspacesError && [401, 403, 404, 422].includes(e.status);
        if (definite) {
          await db.userIntegration.delete({ where: { id: integ.id } }).catch(() => {});
          await db.auditEvent.create({ data: { actorId: userId, action: "auth.revoked", entityType: "User", entityId: userId, summary: "Session ended: Workspaces token no longer valid for this account" } });
          return false;
        }
        return age < GRACE_MS; // Google unreachable: allow a short grace period, then fail closed
      } finally {
        setTimeout(() => inflight.delete(userId), 0);
      }
    })();
    inflight.set(userId, p);
  }
  return p;
}

/** The person actually signed in, re-read from the database on every request. */
const signedInUser = cache(async () => {
  const session = await auth();
  const email = session?.user?.email?.toLowerCase();
  if (!email) return null;
  const user = await db.user.findUnique({ where: { email } });
  if (!user || !user.active) return null;
  if ((session as unknown as { method?: string }).method === "workspaces" && !(await workspacesStillValid(user.id, email))) return null;
  if (!user.lastAccessAt || Date.now() - +user.lastAccessAt > 5 * 60_000) {
    await db.user.update({ where: { id: user.id }, data: { lastAccessAt: new Date(), accessCount: { increment: 1 } } });
  }
  return user;
});

type AppUser = NonNullable<Awaited<ReturnType<typeof signedInUser>>> & { viewingAsBy?: { id: string; name: string | null; email: string } };

/**
 * The user the app should act as. Normally that's the signed-in person. A developer using
 * "view as" sees the app exactly as the chosen user, read-only (every write is refused).
 */
export const currentUser = cache(async (): Promise<AppUser | null> => {
  const me = await signedInUser();
  if (!me) return null;
  if (me.role !== "DEVELOPER" || !me.viewAsUserId) return me;
  const target = await db.user.findUnique({ where: { id: me.viewAsUserId } });
  if (!target || target.id === me.id) return me;
  return { ...target, viewingAsBy: { id: me.id, name: me.name, email: me.email } };
});

/** The real person, ignoring "view as". Only for the view-as controls themselves. */
export const realUser = signedInUser;

export class AuthzError extends Error {}

/** For server actions and route handlers: throws instead of redirecting. Writes are refused during "view as". */
export async function requireRole(min: UserRole, opts: { readOnly?: boolean } = {}) {
  const user = await currentUser();
  if (!user) throw new AuthzError("Not signed in");
  if (user.viewingAsBy && !opts.readOnly) throw new AuthzError("You're viewing as someone else, so changes are turned off. Stop viewing as to make changes.");
  if (!can(user.role, min)) throw new AuthzError(`Requires ${ROLE_LABEL[min].toLowerCase()} access`);
  return user;
}

/** For pages: redirects to login, or shows a 403 when the role is too low. */
export async function requirePageRole(min: UserRole = "VIEWER") {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (!can(user.role, min)) redirect("/forbidden");
  return user;
}
