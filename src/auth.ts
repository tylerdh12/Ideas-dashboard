import NextAuth, { type NextAuthConfig } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { z } from "zod";
import { db } from "@/lib/db";
import { createHash } from "node:crypto";
import { audit } from "@/lib/audit";
import { devLoginEnabled, env, workspacesLoginEnabled } from "@/lib/env";
import { rateLimit } from "@/lib/rate-limit";
import { workspacesIdentity, WorkspacesError } from "@/lib/workspaces";

const providers: NextAuthConfig["providers"] = [];
const allowedDomains = env.AUTH_ALLOWED_DOMAINS?.split(",").map((d) => d.trim().toLowerCase()).filter(Boolean) ?? [];
const domainOk = (email: string) => !allowedDomains.length || allowedDomains.includes(email.split("@")[1]);

if (workspacesLoginEnabled) {
  /**
   * The company SSO can't be connected to this app, so identity comes from Google via the user's
   * own N&T Workspaces token: Workspaces only issues that token to the signed-in Google account, and
   * the account's primary calendar id is its email. Access is still invite-only (the email must be an
   * active user an admin added). The token is stored encrypted, used for that user's own Google
   * actions, and re-checked every AUTH_REVERIFY_MINUTES (see lib/auth.ts).
   */
  providers.push(
    Credentials({
      id: "workspaces",
      name: "Workspaces token",
      credentials: { token: { label: "Workspaces token", type: "password" } },
      authorize: async (raw) => {
        const parsed = z.object({ token: z.string().trim().min(16).max(4000) }).safeParse(raw);
        if (!parsed.success) return null;
        const token = parsed.data.token;
        const tag = createHash("sha256").update(token).digest("hex").slice(0, 16);
        if (!rateLimit("login:all", 60, 60_000) || !rateLimit(`login:${tag}`, 5, 60_000)) return null;
        let email: string;
        try {
          email = await workspacesIdentity.email(token);
        } catch (e) {
          if (!(e instanceof WorkspacesError)) console.error("workspaces sign-in check failed", (e as Error).message);
          return null;
        }
        if (!domainOk(email)) return null;
        const user = await db.user.findUnique({ where: { email } });
        if (!user?.active) {
          await audit({ action: "auth.denied", entityType: "User", summary: "Sign-in refused: verified Google account is not invited or is suspended" });
          return null;
        }
        await db.userIntegration.upsert({
          where: { userId_kind: { userId: user.id, kind: "WORKSPACES_DRIVE" } },
          create: { userId: user.id, kind: "WORKSPACES_DRIVE", tokenCipher: token, tokenLast4: token.slice(-4), verifiedAt: new Date() },
          update: { tokenCipher: token, tokenLast4: token.slice(-4), verifiedAt: new Date() },
        });
        await audit({ actorId: user.id, action: "auth.signin", entityType: "User", entityId: user.id, summary: "Signed in with a verified Workspaces token" });
        return { id: user.id, email: user.email, name: user.name };
      },
    }),
  );
}

if (devLoginEnabled) {
  // Local development only. env.ts refuses to boot staging/production with this on.
  providers.push(
    Credentials({
      id: "dev",
      name: "Dev login",
      credentials: { email: { label: "Email", type: "email" } },
      authorize: async (raw) => {
        const parsed = z.object({ email: z.string().email() }).safeParse(raw);
        if (!parsed.success) return null;
        const user = await db.user.findUnique({ where: { email: parsed.data.email.toLowerCase() } });
        return user?.active ? { id: user.id, email: user.email, name: user.name } : null;
      },
    }),
  );
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers,
  session: { strategy: "jwt", maxAge: 8 * 60 * 60 }, // 8h working-day sessions
  pages: { signIn: "/login", error: "/login" },
  trustHost: true,
  callbacks: {
    /** Invite-only: Workspaces proves identity, but only users an admin added (and kept active) get in. */
    async signIn({ user }) {
      const email = user.email?.toLowerCase();
      if (!email) return false;
      if (!domainOk(email)) return false;
      const row = await db.user.findUnique({ where: { email } });
      return !!row?.active;
    },
    async jwt({ token, user, account }) {
      if (user?.email) token.email = user.email.toLowerCase();
      if (account) token.method = account.provider;
      return token;
    },
    async session({ session, token }) {
      if (token.email) session.user.email = token.email as string;
      (session as unknown as { method?: string }).method = token.method as string | undefined;
      return session;
    },
  },
});
