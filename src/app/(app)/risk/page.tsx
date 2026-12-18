import Link from "next/link";
import { RiskScatter } from "@/components/charts";
import { FilterBar } from "@/components/filter-bar";
import { Card, CardHeader, Empty, PageHeader, StageBadge } from "@/components/ui";
import { requirePageRole } from "@/lib/auth";
import { loadPage } from "@/lib/data";
import { cn, date, money } from "@/lib/format";
import { riskFor } from "@/lib/metrics";
import { OPEN_STAGES } from "@/lib/stages";

export const metadata = { title: "Risk & value" };

const COLOR = { High: "#ef4444", Medium: "#f59e0b", Low: "#22c55e" } as const;

export default async function Risk({ searchParams }: PageProps<"/risk">) {
  await requirePageRole("VIEWER");
  const { rows, all, options } = await loadPage(searchParams);
  const open = rows.filter((r) => OPEN_STAGES.includes(r.stage)).map((r) => ({ r, risk: riskFor(r) }))
    .sort((a, b) => b.risk.score - a.risk.score || (b.r.value ?? 0) - (a.r.value ?? 0));
  const plotted = open.filter((x) => x.r.value !== null);
  return (
    <>
      <PageHeader title="Risk & value" description="A plain, rule-based risk score built only from real fields. Every flag lists its reasons; nothing is guessed." />
      <FilterBar members={options.members} agencies={options.agencies} accounts={options.accounts} stages={options.stages} count={rows.length} total={all.length} />
      {!open.length ? <Card><Empty title="No open deals match these filters" /></Card> : (
        <div className="space-y-4">
          <Card>
            <CardHeader title="Value against risk" description={`${plotted.length} open deals with a value estimate. ${open.length - plotted.length} without one are listed below but not plotted. Click a dot to open the deal.`} />
            <div className="px-3 pb-4">
              <RiskScatter data={plotted.map(({ r, risk }) => ({ id: r.id, title: r.title, risk: risk.score, value: r.value!, color: COLOR[risk.level] }))} />
            </div>
          </Card>
          <Card className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead><tr className="border-b border-border text-left text-muted-foreground">
                <th className="px-4 py-2 font-medium">Deal</th><th className="px-4 py-2 font-medium">Stage</th><th className="px-4 py-2 font-medium">Risk</th>
                <th className="px-4 py-2 font-medium">Why</th><th className="px-4 py-2 font-medium">Value</th><th className="px-4 py-2 font-medium">Due</th>
              </tr></thead>
              <tbody>
                {open.slice(0, 200).map(({ r, risk }) => (
                  <tr key={r.id} className="border-b border-border last:border-0">
                    <td className="px-4 py-2"><Link className="hover:underline" href={`/opportunities/${r.id}`}>{r.title}</Link><div className="text-xs text-muted-foreground">{r.agencyName ?? "No agency"}</div></td>
                    <td className="px-4 py-2"><StageBadge stage={r.pstage} /></td>
                    <td className="px-4 py-2"><span className={cn("rounded px-1.5 py-0.5 text-xs font-medium", risk.level === "High" ? "bg-red-500/15 text-red-700 dark:text-red-300" : risk.level === "Medium" ? "bg-amber-500/15 text-amber-700 dark:text-amber-300" : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300")}>{risk.level} · {risk.score}</span></td>
                    <td className="px-4 py-2 text-muted-foreground">{risk.reasons.map((x) => x.label).join(", ") || "None"}</td>
                    <td className="px-4 py-2 tabular">{money(r.value, { compact: true })}</td>
                    <td className="px-4 py-2">{date(r.dueDate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}
    </>
  );
}
