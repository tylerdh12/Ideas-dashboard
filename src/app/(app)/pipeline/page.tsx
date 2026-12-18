import { PageHeader } from "@/components/ui";
import { FilterBar } from "@/components/filter-bar";
import { Kanban } from "@/components/kanban";
import { loadPage } from "@/lib/data";
import { can, currentUser } from "@/lib/auth";
import { date, money, relDue } from "@/lib/format";
import { getPipeline } from "@/lib/pipeline";
import { ACTIVE_STAGES } from "@/lib/stages";

export const metadata = { title: "Pipeline" };

export default async function Pipeline({ searchParams }: PageProps<"/pipeline">) {
  const sp = await searchParams;
  const { all, rows, options } = await loadPage(Promise.resolve(sp));
  const user = await currentUser();
  const showClosed = sp.closed === "1";
  const pipeline = await getPipeline();
  const stages = showClosed ? pipeline : pipeline.filter((s) => !["LOST", "ARCHIVED"].includes(s.kind));
  const shown = new Set(stages.map((s) => s.key));
  const cards = rows.filter((r) => shown.has(r.stageKey)).map((r) => {
    const due = relDue(r.dueDate);
    const active = ACTIVE_STAGES.includes(r.stage);
    return {
      id: r.id, ideasId: r.ideasId, title: r.title, stage: r.stageKey, value: money(r.value, { compact: true }),
      due: r.dueDate ? (active ? due.text : date(r.dueDate)) : "No due date", dueTone: active && (due.tone === "danger" || due.tone === "warn") ? due.tone : undefined,
      owners: r.owners.map((o) => o.name).join(", "),
    };
  });
  const totals = Object.fromEntries(stages.map((s) => {
    const vals = rows.filter((r) => r.stageKey === s.key && r.value !== null).map((r) => r.value!);
    return [s.key, vals.length ? money(vals.reduce((a, b) => a + b, 0), { compact: true }) : ""];
  }));
  return (
    <>
      <PageHeader title="Pipeline" description="Drag a deal to move it to another stage. Every move is recorded in its history."
        actions={<a href={showClosed ? "/pipeline" : "/pipeline?closed=1"} className="text-sm text-muted-foreground underline">{showClosed ? "Hide lost & archived" : "Show lost & archived"}</a>} />
      <FilterBar members={options.members} agencies={options.agencies} accounts={options.accounts} stages={options.stages} count={rows.length} total={all.length} showStage={false} />
      <Kanban stages={stages} cards={cards} totals={totals} canEdit={can(user?.role, "EDITOR")} />
    </>
  );
}
