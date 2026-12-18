import { Suspense } from "react";
import { signOut } from "@/auth";
import { AppShell } from "@/components/app-shell";
import { aiEnabled } from "@/lib/ai";
import { requirePageRole } from "@/lib/auth";
import { stopViewAs } from "@/app/actions/admin";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requirePageRole("VIEWER");
  async function signOutAction() {
    "use server";
    await signOut({ redirectTo: "/login" });
  }
  return (
    <Suspense>
      <AppShell user={{ name: user.name, email: user.email, role: user.role }} aiEnabled={aiEnabled} signOutAction={signOutAction}
        viewingAs={user.viewingAsBy ? { by: user.viewingAsBy.name ?? user.viewingAsBy.email } : null} stopViewAsAction={stopViewAs}>
        {children}
      </AppShell>
    </Suspense>
  );
}
