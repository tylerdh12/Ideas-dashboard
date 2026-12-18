import { PageHeader } from "@/components/ui";
import { FilterBar } from "@/components/filter-bar";
import { Kanban } from "@/components/kanban";
import { loadPage } from "@/lib/data";
import { can, currentUser } from "@/lib/auth";
import { date, money, relDue } from "@/lib/format";
import { stageCounts } from "@/lib/metrics";
import { ACTIVE_STAGES, STAGES } from "@/lib/stages";

export const metadata = { title: "Pipeline" };

export default async function Pipeline({ searchParams }: PageProps<"/pipeline">) {
  const sp = await searchParams;
  const { all, rows, options } = await loadPage(Promise.resolve(sp));
  const user = await currentUser();
  const showClosed = sp.closed === "1";
  const stages = showClosed ? STAGES : STAGES.filter((s) => !["LOST", "ARCHIVED"].includes(s));
  const counts = stageCounts(rows);
  const cards = rows.filter((r) => stages.includes(r.stage)).map((r) => {
    const due = relDue(r.dueDate);
    const active = ACTIVE_STAGES.includes(r.stage);
    return {
      id: r.id, ideasId: r.ideasId, title: r.title, stage: r.stage, value: money(r.value, { compact: true }),
      due: r.dueDate ? (active ? due.text : date(r.dueDate)) : "No due date", dueTone: active && (due.tone === "danger" || due.tone === "warn") ? due.tone : undefined,
      owners: r.owners.map((o) => o.name).join(", "),
    };
  });
  const totals = Object.fromEntries(stages.map((s) => [s, counts[s].known ? money(counts[s].value, { compact: true }) : ""]));
  return (
    <>
      <PageHeader title="Pipeline" description="Drag a deal to move it to another stage. Every move is recorded in its history."
        actions={<a href={showClosed ? "/pipeline" : "/pipeline?closed=1"} className="text-sm text-muted-foreground underline">{showClosed ? "Hide lost & archived" : "Show lost & archived"}</a>} />
      <FilterBar members={options.members} agencies={options.agencies} accounts={options.accounts} count={rows.length} total={all.length} showStage={false} />
      <Kanban stages={stages} cards={cards} totals={totals} canEdit={can(user?.role, "EDITOR")} />
    </>
  );
}
