import { Card, CardHeader, PageHeader } from "@/components/ui";
import { InviteForm, UserControls } from "@/components/admin/client";
import { ROLE_LABEL, requirePageRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { dateTime } from "@/lib/format";
import { cn } from "@/lib/format";

export const metadata = { title: "Users & access" };

export default async function Users() {
  const me = await requirePageRole("ADMIN");
  const users = await db.user.findMany({ orderBy: [{ active: "desc" }, { role: "asc" }, { email: "asc" }], include: { integrations: { select: { verifiedAt: true } } } });
  const canDeveloper = me.role === "DEVELOPER";
  return (
    <>
      <PageHeader title="Users & access" description="Invite only. A person can sign in only after an admin adds their work email here. Suspending someone ends their access and revokes their tokens right away." />
      <div className="space-y-4">
        <Card className="p-5">
          <div className="mb-1 font-semibold">Invite someone</div>
          <p className="mb-3 text-xs text-muted-foreground"><b>Admin</b> manages deals, data, team and users. <b>User</b> works deals. <b>Read-only</b> can look but not change anything. <b>Developer</b> is an admin who can also view the app as any user.</p>
          <InviteForm canDeveloper={canDeveloper} />
        </Card>
        <Card className="overflow-x-auto">
          <CardHeader title={`${users.length} people`} />
          <table className="w-full min-w-[720px] text-sm">
            <thead><tr className="border-y border-border text-left text-muted-foreground">
              <th className="px-4 py-2 font-medium">Person</th><th className="px-4 py-2 font-medium">Access</th><th className="px-4 py-2 font-medium">Last seen</th><th className="px-4 py-2 font-medium">Workspaces</th><th className="px-4 py-2" />
            </tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className={cn("border-b border-border last:border-0", !u.active && "opacity-60")}>
                  <td className="px-4 py-2"><div className="font-medium">{u.name ?? "—"}</div><div className="text-xs text-muted-foreground">{u.email}</div></td>
                  <td className="px-4 py-2">{ROLE_LABEL[u.role]}{!u.active && <span className="ml-2 text-xs text-red-600">suspended</span>}</td>
                  <td className="px-4 py-2 text-xs text-muted-foreground">{u.lastAccessAt ? dateTime(u.lastAccessAt) : "never"}</td>
                  <td className="px-4 py-2 text-xs text-muted-foreground">{u.integrations[0]?.verifiedAt ? `checked ${dateTime(u.integrations[0].verifiedAt)}` : "not connected"}</td>
                  <td className="px-4 py-2"><UserControls id={u.id} role={u.role} active={u.active} canDeveloper={canDeveloper} self={u.id === me.id} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </>
  );
}
