import { Suspense } from "react";
import { signOut } from "@/auth";
import { AppShell } from "@/components/app-shell";
import { aiEnabled } from "@/lib/ai";
import { requirePageRole } from "@/lib/auth";
import { stopViewAs } from "@/app/actions/admin";
import { db } from "@/lib/db";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requirePageRole("VIEWER");
  const unread = await db.notification.count({ where: { userId: user.id, readAt: null } });
  async function signOutAction() {
    "use server";
    await signOut({ redirectTo: "/login" });
  }
  return (
    <Suspense>
      <AppShell user={{ name: user.name, email: user.email, role: user.role }} aiEnabled={aiEnabled} signOutAction={signOutAction} unread={unread}
        viewingAs={user.viewingAsBy ? { by: user.viewingAsBy.name ?? user.viewingAsBy.email } : null} stopViewAsAction={stopViewAs}>
        {children}
      </AppShell>
    </Suspense>
  );
}
