import Link from "next/link";
import { Card, CardHeader, Empty, PageHeader, StageBadge } from "@/components/ui";
import { requirePageRole } from "@/lib/auth";
import { loadAllOpportunities } from "@/lib/data";
import { date, money, pct } from "@/lib/format";
import { riskFor, winRate } from "@/lib/metrics";
import { cn } from "@/lib/format";

export const metadata = { title: "Compare deals" };

const FACTORS = ["Customer", "Technical", "Competitive", "Price", "Capacity"];
const DECISION: Record<string, string> = { UNDECIDED: "Undecided", BID: "Bid", NO_BID: "No bid" };

export default async function Compare({ searchParams }: PageProps<"/compare">) {
  await requirePageRole("VIEWER");
  const sp = await searchParams;
  const ids = (Array.isArray(sp.id) ? sp.id : sp.id ? [sp.id] : []).slice(0, 4);
  const all = await loadAllOpportunities();
  const deals = ids.map((id) => all.find((d) => d.id === id)).filter((d) => !!d);

  if (deals.length < 2) {
    return (
      <>
        <PageHeader title="Compare deals" />
        <Card><Empty title="Pick two to four deals">Tick the boxes on the <Link className="underline" href="/opportunities">Opportunities</Link> list, then press “Compare selected”.</Empty></Card>
      </>
    );
  }

  // Track record with each agency, from decided deals only (never invented).
  const agencyRate = (agencyId: string | null) => {
    if (!agencyId) return null;
    const past = all.filter((d) => d.agencyId === agencyId && (d.stage === "WON" || d.stage === "LOST"));
    return { rate: winRate(past).rate, n: past.length };
  };

  const total = (s: (number | null)[]) => (s.every((x) => x === null) ? null : s.reduce<number>((a, x) => a + (x ?? 0), 0));

  type Row = { label: string; cells: React.ReactNode[]; best?: number };
  const nums = (vals: (number | null)[], higherBetter = true) => {
    const ok = vals.filter((v): v is number => v !== null);
    if (ok.length < 2) return undefined;
    const target = higherBetter ? Math.max(...ok) : Math.min(...ok);
    return vals.findIndex((v) => v === target);
  };

  const values = deals.map((d) => d.value);
  const totals = deals.map((d) => total(d.scores));
  const risks = deals.map((d) => riskFor(d));
  const rates = deals.map((d) => agencyRate(d.agencyId));

  const rows: Row[] = [
    { label: "Stage", cells: deals.map((d) => <StageBadge key={d.id} stage={d.pstage} />) },
    { label: "Agency", cells: deals.map((d) => d.agencyName ?? "—") },
    { label: "Estimated value", cells: values.map((v) => money(v)), best: nums(values) },
    { label: "Response due", cells: deals.map((d) => date(d.dueDate)) },
    { label: "Win probability", cells: deals.map((d) => (d.probability === null ? "Not set" : `${d.probability}%`)) },
    { label: "Lead owner", cells: deals.map((d) => d.owners.find((o) => o.isLead)?.name ?? d.owners[0]?.name ?? "Unassigned") },
    { label: "Set-aside", cells: deals.map((d) => d.setAside ?? "—") },
    { label: "Contract vehicle", cells: deals.map((d) => d.contractVehicle ?? "—") },
    { label: "Incumbent", cells: deals.map((d) => d.incumbent ?? "—") },
    ...FACTORS.map((f, i) => {
      const v = deals.map((d) => d.scores[i]);
      return { label: `${f} (1–5)`, cells: v.map((x) => x ?? "—"), best: nums(v) };
    }),
    { label: "Scorecard total (of 25)", cells: totals.map((t) => (t === null ? "Not scored" : t)), best: nums(totals) },
    { label: "Decision", cells: deals.map((d) => DECISION[d.decision] ?? d.decision) },
    { label: "Risk", cells: risks.map((r) => `${r.level} (${r.score})`), best: nums(risks.map((r) => r.score), false) },
    { label: "Risk reasons", cells: risks.map((r) => (r.reasons.length ? r.reasons.map((x) => x.label).join(", ") : "None")) },
    { label: "Our record with this agency", cells: rates.map((r) => (r && r.n ? `${pct(r.rate)} won of ${r.n} decided` : "No history")) },
  ];

  return (
    <>
      <PageHeader title="Compare deals" description="Side by side, with the strongest value in each row highlighted. For AI odds against past wins, open a deal's AI tab." />
      <Card className="overflow-x-auto">
        <CardHeader title={`${deals.length} deals`} />
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-y border-border text-left">
              <th className="w-48 px-4 py-2 font-medium text-muted-foreground">Field</th>
              {deals.map((d) => (
                <th key={d.id} className="px-4 py-2 align-top font-medium">
                  <Link href={`/opportunities/${d.id}`} className="hover:underline">{d.title}</Link>
                  <div className="text-xs font-normal text-muted-foreground">{d.ideasId ?? "No IDEAS ID"} · <Link className="underline" href={`/opportunities/${d.id}?tab=ai`}>AI odds</Link></div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-b border-border last:border-0">
                <td className="px-4 py-2 text-muted-foreground">{r.label}</td>
                {r.cells.map((c, i) => (
                  <td key={i} className={cn("px-4 py-2 align-top", r.best === i && "bg-emerald-500/10 font-medium text-emerald-700 dark:text-emerald-300")}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}
