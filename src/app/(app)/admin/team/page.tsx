import { Card, CardHeader, PageHeader } from "@/components/ui";
import { AliasResolver, MemberActive, MemberForm } from "@/components/admin/client";
import { requirePageRole } from "@/lib/auth";
import { db } from "@/lib/db";

export const metadata = { title: "Team & owners" };

export default async function Team() {
  await requirePageRole("ADMIN");
  const [members, aliases] = await Promise.all([
    db.teamMember.findMany({ orderBy: [{ active: "desc" }, { name: "asc" }], include: { _count: { select: { assignments: true } } } }),
    db.ownerAlias.findMany({ where: { teamMemberId: null, meansUnassigned: false }, orderBy: { createdAt: "desc" }, take: 100 }),
  ]);
  const active = members.filter((m) => m.active).map((m) => ({ id: m.id, name: m.name }));
  return (
    <>
      <PageHeader title="Team & owners" description="The people who cover deals, how many each can carry, and how messy owner names from the tracker map to them." />
      <div className="space-y-4">
        {!!aliases.length && (
          <Card>
            <CardHeader title={`Owner names to sort out (${aliases.length})`} description="These came from the tracker and don't match anyone yet. Pick who each one is; matching deals update." />
            <ul className="px-5 pb-4 text-sm">
              {aliases.map((a) => (
                <li key={a.id} className="flex items-center justify-between border-t border-border py-2">
                  <code className="text-xs">{a.raw}</code>
                  <AliasResolver id={a.id} members={active} />
                </li>
              ))}
            </ul>
          </Card>
        )}
        <Card className="p-5">
          <div className="mb-3 font-semibold">Add a team member</div>
          <MemberForm />
        </Card>
        <Card>
          <CardHeader title="Team" />
          <ul className="px-5 pb-4">
            {members.map((m) => (
              <li key={m.id} className="flex flex-wrap items-end justify-between gap-3 border-t border-border py-3">
                <MemberForm member={{ id: m.id, name: m.name, email: m.email, capacity: m.capacity }} />
                <div className="flex items-center gap-3 text-xs text-muted-foreground">{m._count.assignments} deals{!m.active && " · inactive"}<MemberActive id={m.id} active={m.active} /></div>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
