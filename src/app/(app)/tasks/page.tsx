import Link from "next/link";
import { Card, Empty, PageHeader } from "@/components/ui";
import { TaskRow } from "@/components/deal/workflow-bits";
import { can, requirePageRole } from "@/lib/auth";
import { date } from "@/lib/format";
import { db } from "@/lib/db";

export const metadata = { title: "Tasks" };

/** Every open task across deals: who does what by when (Carrie and Kirk, Aug 5 / Sep 16). */
export default async function Tasks({ searchParams }: PageProps<"/tasks">) {
  const user = await requirePageRole("VIEWER");
  const sp = await searchParams;
  const me = await db.user.findUnique({ where: { id: user.id }, select: { teamMemberId: true } });
  const mineOnly = sp.mine === "1" && !!me?.teamMemberId;
  const showDone = sp.done === "1";
  const tasks = await db.dealTask.findMany({
    where: { ...(showDone ? {} : { status: "OPEN" }), ...(mineOnly ? { ownerId: me!.teamMemberId } : {}) },
    include: { owner: { select: { name: true } }, opportunity: { select: { id: true, ideasId: true, title: true } } },
    orderBy: [{ status: "asc" }, { dueDate: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    take: 500,
  });
  const now = new Date();
  const editable = can(user.role, "EDITOR") && !user.viewingAsBy;
  const late = tasks.filter((t) => t.status === "OPEN" && t.dueDate && t.dueDate < now);
  const q = (o: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ mine: mineOnly ? "1" : undefined, done: showDone ? "1" : undefined, ...o })) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/tasks?${s}` : "/tasks";
  };
  return (
    <>
      <PageHeader title="Tasks" description={`${tasks.filter((t) => t.status === "OPEN").length} open, ${late.length} late. Add tasks from a deal's Tasks tab.`}
        actions={
          <div className="flex gap-3 text-sm">
            {me?.teamMemberId && <Link className="underline" href={q({ mine: mineOnly ? undefined : "1" })}>{mineOnly ? "Everyone's tasks" : "Only my tasks"}</Link>}
            <Link className="underline" href={q({ done: showDone ? undefined : "1" })}>{showDone ? "Hide finished" : "Show finished"}</Link>
          </div>
        } />
      {tasks.length ? (
        <Card>
          <ul className="[&>li:first-child]:border-t-0">
            {tasks.map((t) => (
              <TaskRow key={t.id} editable={editable} deal={{ id: t.opportunity.id, label: `${t.opportunity.ideasId}: ${t.opportunity.title}` }}
                task={{ id: t.id, title: t.title, status: t.status, dueDate: t.dueDate ? date(t.dueDate) : null, owner: t.owner?.name ?? null, late: t.status === "OPEN" && !!t.dueDate && t.dueDate < now }} />
            ))}
          </ul>
        </Card>
      ) : <Card><Empty title="No tasks">{mineOnly ? "Nothing is assigned to you." : "Nobody has open tasks."}</Empty></Card>}
    </>
  );
}
