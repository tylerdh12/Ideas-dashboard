import Link from "next/link";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { TriageButtons } from "@/components/triage-row";
import { can, requirePageRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { date, money, relDue, toNum } from "@/lib/format";
import { coverageByOwner } from "@/lib/metrics";
import { loadAllOpportunities } from "@/lib/data";

export const metadata = { title: "Intake queue" };

/**
 * New notices (from the extension, tracker sync or CSV) wait here until someone keeps or passes on
 * them. Match flags come from the team's own history, not AI, so they're instant and explainable.
 */
export default async function Intake() {
  const user = await requirePageRole("VIEWER");
  const [queue, all, members] = await Promise.all([
    db.opportunity.findMany({ where: { triagedAt: null, stage: "NEW" }, include: { agency: true, documents: { select: { id: true } } }, orderBy: { createdAt: "desc" }, take: 200 }),
    loadAllOpportunities(),
    db.teamMember.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, capacity: true } }),
  ]);
  const coverage = coverageByOwner(all, members);
  const load = new Map(coverage.map((c) => [c.id, c]));
  const leastLoaded = [...members].sort((a, b) => (load.get(a.id)?.active ?? 0) / a.capacity - (load.get(b.id)?.active ?? 0) / b.capacity)[0];

  const flagsFor = (q: (typeof queue)[number]) => {
    const flags: { text: string; tone: "good" | "warn" | "info" }[] = [];
    const sameAgency = all.filter((r) => r.agencyId && r.agencyId === q.agencyId && r.id !== q.id);
    const won = sameAgency.filter((r) => r.stage === "WON").length;
    const lost = sameAgency.filter((r) => r.stage === "LOST").length;
    if (won + lost) flags.push({ text: `${q.agency?.name}: ${won} won / ${lost} lost before`, tone: won >= lost ? "good" : "warn" });
    else if (q.agency) flags.push({ text: `No history with ${q.agency.name}`, tone: "info" });
    const words = new Set(q.title.toLowerCase().split(/\W+/).filter((w) => w.length > 4));
    const similarWon = all.filter((r) => r.stage === "WON" && r.title.toLowerCase().split(/\W+/).filter((w) => words.has(w)).length >= 2).length;
    if (similarWon) flags.push({ text: `${similarWon} similar won deal${similarWon > 1 ? "s" : ""}`, tone: "good" });
    if (q.dueDate) {
      const d = relDue(q.dueDate);
      if (d.tone) flags.push({ text: `Due ${d.text}`, tone: "warn" });
    } else flags.push({ text: "No due date", tone: "info" });
    // Prior owner for this agency is the most natural suggestion
    return flags;
  };
  const suggestOwner = (agencyId: string | null) => {
    const prior = all.filter((r) => r.agencyId === agencyId && r.owners.length).flatMap((r) => r.owners.filter((o) => o.isLead).map((o) => o.id));
    const counts = new Map<string, number>();
    prior.forEach((id) => counts.set(id, (counts.get(id) ?? 0) + 1));
    const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    const c = best ? load.get(best) : undefined;
    return best && c && (!c.capacity || c.active < c.capacity) ? best : leastLoaded?.id;
  };
  const tone = { good: "border-green-300 text-green-700 dark:text-green-400", warn: "border-amber-300 text-amber-700 dark:text-amber-400", info: "" };

  return (
    <>
      <PageHeader title="Intake queue" description="New IDEAS notices nobody has looked at yet. Keep the ones worth a closer look, pass on the rest. Suggested owner = who has led this agency before, unless they're at capacity." />
      <Card>
        {queue.length ? (
          <table className="w-full text-sm">
            <tbody>
              {queue.map((q) => (
                <tr key={q.id} className="border-b border-border align-top last:border-0">
                  <td className="px-5 py-3">
                    <Link href={`/opportunities/${q.id}`} className="font-medium hover:underline">{q.title}</Link>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      <span className="font-mono">{q.ideasId}</span> · {q.agency?.name ?? "No agency"} · {money(toNum(q.estimatedValue))} · due {date(q.dueDate)} · via {q.source.toLowerCase()}
                      {q.documents.length > 0 && ` · ${q.documents.length} document${q.documents.length > 1 ? "s" : ""}`}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">{flagsFor(q).map((f, i) => <Badge key={i} className={tone[f.tone]}>{f.text}</Badge>)}</div>
                  </td>
                  <td className="w-[420px] px-5 py-3">
                    {can(user.role, "EDITOR") ? <TriageButtons id={q.id} members={members} suggested={suggestOwner(q.agencyId)} /> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty title="Inbox zero">New notices captured with the browser extension land here.</Empty>}
      </Card>
    </>
  );
}
