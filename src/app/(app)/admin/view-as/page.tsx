import { redirect } from "next/navigation";
import { Card, CardHeader, PageHeader } from "@/components/ui";
import { ViewAsButton } from "@/components/admin/client";
import { realUser, ROLE_LABEL } from "@/lib/auth";
import { db } from "@/lib/db";

export const metadata = { title: "View as user" };

export default async function ViewAs() {
  const me = await realUser();
  if (!me) redirect("/login");
  if (me.role !== "DEVELOPER") redirect("/forbidden");
  const users = await db.user.findMany({ where: { id: { not: me.id } }, orderBy: [{ role: "asc" }, { name: "asc" }] });
  return (
    <>
      <PageHeader title="View as user" description="See the app exactly as someone else does, to check what they can see and do. It's read-only: nothing can be changed while viewing as. Every start and stop is written to the audit log." />
      <Card>
        <CardHeader title="People" />
        <ul className="px-5 pb-4 text-sm">
          {users.map((u) => (
            <li key={u.id} className="flex items-center justify-between border-t border-border py-2">
              <span><span className="font-medium">{u.name ?? u.email}</span> <span className="text-muted-foreground">· {ROLE_LABEL[u.role]}{!u.active && " · suspended"}</span></span>
              <ViewAsButton id={u.id} />
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
