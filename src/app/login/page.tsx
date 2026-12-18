import { redirect } from "next/navigation";
import { AuthError } from "next-auth";
import { signIn } from "@/auth";
import { currentUser } from "@/lib/auth";
import { devLoginEnabled, workspacesLoginEnabled } from "@/lib/env";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  if (await currentUser()) redirect("/");
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? sp.error : null;

  async function workspaces(formData: FormData) {
    "use server";
    try {
      await signIn("workspaces", { token: String(formData.get("token") ?? ""), redirectTo: "/" });
    } catch (e) {
      if (e instanceof AuthError) redirect("/login?error=AccessDenied");
      throw e;
    }
  }
  async function dev(formData: FormData) {
    "use server";
    try {
      await signIn("dev", { email: String(formData.get("email") ?? ""), redirectTo: "/" });
    } catch (e) {
      if (e instanceof AuthError) redirect("/login?error=AccessDenied");
      throw e;
    }
  }

  return (
    <div className="grid min-h-screen place-items-center p-6">
      <div className="w-full max-w-sm rounded-xl border border-border bg-panel p-6">
        <div className="mb-6 flex items-center gap-2.5">
          <div className="grid size-9 place-items-center rounded-lg bg-accent text-xs font-bold text-accent-fg">ID</div>
          <div>
            <div className="font-semibold">IDEAS Dashboard</div>
            <div className="text-xs text-fg-muted">Invite only</div>
          </div>
        </div>
        {error && (
          <p className="mb-4 rounded-md border border-red-300 bg-red-50 p-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
            We couldn’t sign you in. Check that you pasted your current N&amp;T Workspaces token, that Google Calendar is connected in Workspaces, and that an admin has invited you.
          </p>
        )}
        {workspacesLoginEnabled && (
          <form action={workspaces} className="space-y-2">
            <label className="block text-sm font-medium" htmlFor="token">Your N&amp;T Workspaces token</label>
            <input id="token" name="token" type="password" required autoComplete="off" className="h-9 w-full rounded-md border border-border bg-panel px-2.5" />
            <p className="text-xs text-fg-muted">
              In N&amp;T Workspaces open <b>API Token</b> and copy your token. Make sure <b>Google Calendar</b> is connected under My Apps: we use it to confirm who you are. Your token is stored encrypted and is used only for your own Google actions.
            </p>
            <button className="h-9 w-full rounded-md bg-accent font-medium text-accent-fg">Sign in</button>
          </form>
        )}
        {devLoginEnabled && (
          <form action={dev} className="mt-5 space-y-2 border-t border-border pt-5">
            <p className="text-xs text-fg-muted">Development login (never available in production). Seeded users: dev@, admin@, user@, readonly@example.com</p>
            <input name="email" type="email" required defaultValue="dev@example.com" className="h-9 w-full rounded-md border border-border bg-panel px-2.5" />
            <button className="h-9 w-full rounded-md border border-border font-medium hover:bg-muted">Dev sign in</button>
          </form>
        )}
        {!devLoginEnabled && !workspacesLoginEnabled && (
          <p className="text-xs text-fg-muted">No sign-in method is configured. Set AUTH_WORKSPACES=true and WORKSPACES_ACTIONS_URL (see README).</p>
        )}
      </div>
    </div>
  );
}
