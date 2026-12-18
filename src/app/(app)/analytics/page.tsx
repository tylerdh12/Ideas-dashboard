import Link from "next/link";
import { Bars, Donut, Trend } from "@/components/charts";
import { FilterBar } from "@/components/filter-bar";
import { SlidesExport } from "@/components/slides-export";
import { Card, CardHeader, Empty, PageHeader, Stat } from "@/components/ui";
import { loadPage } from "@/lib/data";
import { requirePageRole } from "@/lib/auth";
import { cn, date, money, pct } from "@/lib/format";
import { agingSinceRelease, bidNoBid, byAgency, byLocation, coverageByOwner, cycleTime, intakeLag, intakeVolume, monthlyIntake, noBidReasonCounts, salesAckCounts, stageCounts, sumValue, weightedPipeline, winRate } from "@/lib/metrics";
import { NO_BID_LABEL } from "@/lib/no-bid";
import { OPEN_STAGES, STAGES, STAGE_META } from "@/lib/stages";

export const metadata = { title: "Analytics" };

const TABS = [
  { key: "summary", label: "Summary" },
  { key: "volume", label: "Volume" },
  { key: "coverage", label: "Who covers what" },
  { key: "agencies", label: "Agencies" },
  { key: "winloss", label: "Win / loss" },
  { key: "bid", label: "Bid / no-bid" },
  { key: "leadership", label: "Leadership" },
  { key: "locations", label: "Locations" },
] as const;

export default async function Analytics({ searchParams }: PageProps<"/analytics">) {
  await requirePageRole("VIEWER");
  const sp = await searchParams;
  const tab = TABS.find((t) => t.key === sp.tab)?.key ?? "summary";
  const { rows, all, options, members } = await loadPage(Promise.resolve(sp));
  const qs = (t: string) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (typeof v === "string" && k !== "tab") p.set(k, v);
    p.set("tab", t);
    return `?${p}`;
  };

  const wr = winRate(rows);
  const open = rows.filter((r) => OPEN_STAGES.includes(r.stage));
  const ov = sumValue(open);
  const wp = weightedPipeline(rows);
  const ct = cycleTime(rows);
  const counts = stageCounts(rows);
  const decided = rows.filter((r) => r.stage === "WON" || r.stage === "LOST");

  return (
    <>
      <PageHeader title="Analytics" description="Every number comes from one shared set of calculations, so the same metric never disagrees between pages." actions={<SlidesExport />} />
      <FilterBar members={options.members} agencies={options.agencies} accounts={options.accounts} count={rows.length} total={all.length} />

      <nav className="mb-4 flex gap-1 overflow-x-auto border-b border-border text-sm">
        {TABS.map((t) => (
          <Link key={t.key} href={qs(t.key)} scroll={false}
            className={cn("-mb-px border-b-2 px-3 py-2 whitespace-nowrap", tab === t.key ? "border-accent font-medium" : "border-transparent text-fg-muted hover:text-fg")}>{t.label}</Link>
        ))}
      </nav>

      {!rows.length ? <Card><Empty title="No deals match these filters" /></Card> : (
        <>
          {tab === "summary" && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Stat label="Win rate" value={pct(wr.rate)} sub={`${wr.won} won of ${wr.decided} decided`} />
                <Stat label="Open pipeline" value={money(ov.total, { compact: true })} sub={`${ov.known} of ${open.length} deals have a value`} />
                <Stat label="Weighted pipeline" value={money(wp.value, { compact: true })} sub={`${wp.n} deals with value and probability`} />
                <Stat label="Intake to decision" value={ct.days === null ? "—" : `${ct.days} days`} sub={`average of ${ct.n} decided`} />
              </div>
              <Card>
                <CardHeader title="Deals by stage" />
                <div className="px-3 pb-4">
                  <Donut data={STAGES.filter((s) => counts[s].count).map((s) => ({ name: STAGE_META[s].label, value: counts[s].count, color: STAGE_META[s].color }))} />
                </div>
              </Card>
            </div>
          )}

          {tab === "volume" && (() => {
            const m = monthlyIntake(rows, 12);
            const v = intakeVolume(rows);
            return (
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="grid grid-cols-2 gap-3 lg:col-span-2 md:grid-cols-4">
                  <Stat label="Per day, last 7 days" value={v.perDay7} />
                  <Stat label="Last 7 days" value={v.daily.slice(-7).reduce((a, b) => a + b.count, 0)} />
                  <Stat label="Last 30 days" value={v.daily.reduce((a, b) => a + b.count, 0)} />
                  <Stat label="This week" value={v.weekly.at(-1)?.count ?? 0} />
                </div>
                <Card>
                  <CardHeader title="New notices per day" description="Last 30 days, by the day they came into the dashboard." />
                  <div className="px-3 pb-4"><Bars data={v.daily} x="label" series={[{ key: "count", label: "Notices", color: "#3b82f6" }]} height={240} /></div>
                </Card>
                <Card>
                  <CardHeader title="New notices per week" description="Last 12 weeks." />
                  <div className="px-3 pb-4"><Bars data={v.weekly} x="label" series={[{ key: "count", label: "Notices", color: "#6366f1" }]} height={240} /></div>
                </Card>
                <Card className="lg:col-span-2">
                  <CardHeader title="New deals per month" description="Stacked by the stage each deal is in today." />
                  <div className="px-3 pb-4"><Bars data={m} x="label" stacked series={STAGES.map((s) => ({ key: s, label: STAGE_META[s].label, color: STAGE_META[s].color }))} height={300} /></div>
                </Card>
                <Card className="lg:col-span-2">
                  <CardHeader title="Estimated value of new deals per month" description="Deals with no estimate are left out, not counted as $0." />
                  <div className="px-3 pb-4"><Trend data={m} x="label" money series={[{ key: "value", label: "Value", color: "#3b82f6" }]} /></div>
                </Card>
              </div>
            );
          })()}

          {tab === "coverage" && (() => {
            const cov = coverageByOwner(rows, members);
            return (
              <Card className="overflow-x-auto">
                <CardHeader title="Who covers what" description="Active deals per person against their capacity. A deal with two owners counts for both." />
                <table className="w-full min-w-[720px] text-sm">
                  <thead><tr className="border-y border-border text-left text-fg-muted">
                    <th className="px-4 py-2 font-medium">Person</th><th className="px-4 py-2 font-medium">Active</th><th className="px-4 py-2 font-medium">Load</th>
                    <th className="px-4 py-2 font-medium">Due in 14 days</th><th className="px-4 py-2 font-medium">Overdue</th><th className="px-4 py-2 font-medium">Open value</th><th className="px-4 py-2 font-medium">Next due</th>
                  </tr></thead>
                  <tbody>
                    {cov.map((c) => {
                      const load = c.capacity ? c.active / c.capacity : null;
                      return (
                        <tr key={c.id} className="border-b border-border last:border-0">
                          <td className="px-4 py-2"><Link className="hover:underline" href={`/opportunities?owner=${c.id}`}>{c.name}</Link></td>
                          <td className="px-4 py-2 tabular">{c.active}{c.capacity ? <span className="text-fg-muted"> / {c.capacity}</span> : null}</td>
                          <td className="px-4 py-2">
                            {load === null ? <span className="text-fg-muted">No capacity set</span> : (
                              <div className="flex items-center gap-2">
                                <div className="h-2 w-28 overflow-hidden rounded bg-muted"><div className={cn("h-full", load > 1 ? "bg-red-500" : load > 0.8 ? "bg-amber-500" : "bg-emerald-500")} style={{ width: `${Math.min(100, load * 100)}%` }} /></div>
                                <span className="tabular text-xs">{Math.round(load * 100)}%</span>
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-2 tabular">{c.due14}</td>
                          <td className={cn("px-4 py-2 tabular", c.overdue > 0 && "font-medium text-red-600")}>{c.overdue}</td>
                          <td className="px-4 py-2 tabular">{c.valueKnown ? money(c.value, { compact: true }) : "—"}</td>
                          <td className="px-4 py-2">{date(c.nextDue)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </Card>
            );
          })()}

          {tab === "agencies" && (() => {
            const ag = byAgency(rows).slice(0, 25);
            return (
              <div className="space-y-4">
                <Card>
                  <CardHeader title="Deals by agency" description="Top 25 by count." />
                  <div className="px-3 pb-4"><Bars data={ag.slice(0, 12)} x="name" layout="vertical" height={Math.max(220, ag.slice(0, 12).length * 30)} series={[{ key: "open", label: "Open", color: "#3b82f6" }, { key: "won", label: "Won", color: "#22c55e" }, { key: "lost", label: "Lost", color: "#ef4444" }]} stacked /></div>
                </Card>
                <Card className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-sm">
                    <thead><tr className="border-b border-border text-left text-fg-muted">
                      <th className="px-4 py-2 font-medium">Agency</th><th className="px-4 py-2 font-medium">Deals</th><th className="px-4 py-2 font-medium">Open</th><th className="px-4 py-2 font-medium">Won</th><th className="px-4 py-2 font-medium">Lost</th><th className="px-4 py-2 font-medium">Win rate</th><th className="px-4 py-2 font-medium">Known value</th>
                    </tr></thead>
                    <tbody>{ag.map((a) => (
                      <tr key={a.id ?? "none"} className="border-b border-border last:border-0">
                        <td className="px-4 py-2">{a.id ? <Link className="hover:underline" href={`/opportunities?agency=${a.id}`}>{a.name}</Link> : a.name}</td>
                        <td className="px-4 py-2 tabular">{a.total}</td><td className="px-4 py-2 tabular">{a.open}</td><td className="px-4 py-2 tabular">{a.won}</td><td className="px-4 py-2 tabular">{a.lost}</td>
                        <td className="px-4 py-2 tabular">{pct(a.winRate)}</td><td className="px-4 py-2 tabular">{money(a.value, { compact: true })}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </Card>
              </div>
            );
          })()}

          {tab === "winloss" && (() => {
            const reasons = new Map<string, { won: number; lost: number }>();
            for (const d of decided) {
              const k = (d.outcomeReason ?? "").trim() || "No reason recorded";
              const e = reasons.get(k) ?? { won: 0, lost: 0 };
              if (d.stage === "WON") e.won++; else e.lost++;
              reasons.set(k, e);
            }
            const list = [...reasons.entries()].map(([reason, v]) => ({ reason, ...v, total: v.won + v.lost })).sort((a, b) => b.total - a.total);
            const winners = new Map<string, number>();
            for (const d of decided) if (d.stage === "LOST" && d.awardedTo) winners.set(d.awardedTo, (winners.get(d.awardedTo) ?? 0) + 1);
            return (
              <div className="grid gap-4 lg:grid-cols-2">
                <Card className="lg:col-span-2">
                  <CardHeader title="Why we win and lose" description="From the reason recorded with each award decision. Record reasons on the deal's Decision tab." />
                  {list.length ? <div className="px-3 pb-4"><Bars data={list.slice(0, 12)} x="reason" layout="vertical" stacked height={Math.max(200, Math.min(12, list.length) * 32)} series={[{ key: "won", label: "Won", color: "#22c55e" }, { key: "lost", label: "Lost", color: "#ef4444" }]} /></div> : <Empty title="No decided deals yet" />}
                </Card>
                <Card>
                  <CardHeader title="Who beat us" description="Awardee on deals we lost." />
                  <ul className="px-5 pb-4 text-sm">
                    {[...winners.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([n, c]) => <li key={n} className="flex justify-between py-1"><span>{n}</span><span className="tabular text-fg-muted">{c}</span></li>)}
                    {!winners.size && <li className="text-fg-muted">No awardees recorded.</li>}
                  </ul>
                </Card>
                <Card>
                  <CardHeader title="Totals" />
                  <div className="grid grid-cols-2 gap-3 px-5 pb-5">
                    <Stat label="Won" value={wr.won} tone="good" />
                    <Stat label="Lost" value={wr.lost} tone="danger" />
                  </div>
                </Card>
              </div>
            );
          })()}
          {tab === "bid" && (() => {
            const b = bidNoBid(rows);
            const r = noBidReasonCounts(rows, NO_BID_LABEL);
            return (
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="grid grid-cols-2 gap-3 lg:col-span-2 md:grid-cols-4">
                  <Stat label="Bid" value={b.pursue} tone="good" />
                  <Stat label="No bid" value={b.noBid} />
                  <Stat label="Bid rate" value={pct(b.bidRate)} sub={`${b.undecided} not decided yet`} />
                  <Stat label="Reversed to no-bid" value={b.reversed} sub="Started as a bid, then dropped" href={`/opportunities?flag=reversed`} />
                </div>
                <Card className="lg:col-span-2">
                  <CardHeader title="Why we don't bid" description={`From the reasons picked with each no-bid decision. A deal with two reasons counts for both.${r.unreasoned ? ` ${r.unreasoned} older no-bids have no reason recorded.` : ""}`} />
                  {r.list.length ? <div className="px-3 pb-4"><Bars data={r.list} x="reason" layout="vertical" height={Math.max(200, r.list.length * 32)} series={[{ key: "count", label: "Deals", color: "#f59e0b" }]} /></div> : <Empty title="No no-bid reasons recorded yet" />}
                </Card>
              </div>
            );
          })()}

          {tab === "leadership" && (() => {
            const lag = intakeLag(rows);
            const aging = agingSinceRelease(rows);
            const ack = salesAckCounts(rows.filter((x) => OPEN_STAGES.includes(x.stage)));
            return (
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="grid grid-cols-2 gap-3 lg:col-span-2 md:grid-cols-4">
                  <Stat label="Release to dashboard" value={lag.releaseToSurfaced === null ? "—" : `${lag.releaseToSurfaced} days`} sub={`average of ${lag.surfacedN} with a release date`} />
                  <Stat label="Release to sales" value={lag.releaseToSales === null ? "—" : `${lag.releaseToSales} days`} sub={`average of ${lag.salesN} sent to sales`} />
                  <Stat label="Waiting on sales" value={ack.PENDING ?? 0} tone={ack.PENDING ? "warn" : undefined} href="/opportunities?ack=PENDING" />
                  <Stat label="Declined by sales" value={ack.DECLINED ?? 0} href="/opportunities?ack=DECLINED" />
                </div>
                <Card className="lg:col-span-2">
                  <CardHeader title={`Undecided 14+ days after release (${aging.length})`} description="Active deals nobody has made a bid decision on yet." />
                  {aging.length ? (
                    <ul className="divide-y divide-border text-sm">
                      {aging.slice(0, 50).map((x) => (
                        <li key={x.id} className="flex gap-3 px-5 py-2">
                          <Link href={`/opportunities/${x.id}`} className="flex-1 truncate hover:underline">{x.ideasId}: {x.title}</Link>
                          <span className="text-fg-muted">{x.owners.map((o) => o.name).join(", ") || "Unassigned"}</span>
                          <span className="w-24 text-right text-fg-muted tabular">{date(x.rfpReleaseDate ?? x.createdAt)}</span>
                        </li>
                      ))}
                    </ul>
                  ) : <Empty title="Nothing is waiting on a decision" />}
                </Card>
              </div>
            );
          })()}

          {tab === "locations" && (() => {
            const locs = byLocation(rows);
            return (
              <Card>
                <CardHeader title="Opportunities by base or installation" description="From the location on each deal. Locations the AI suggested are marked for review on the deal until someone confirms them." />
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-xs text-fg-muted"><tr className="border-b border-border"><th className="px-5 py-2 text-left font-medium">Location</th><th className="px-3 py-2 text-right font-medium">Total</th><th className="px-3 py-2 text-right font-medium">Open</th><th className="px-3 py-2 text-right font-medium">Won</th><th className="px-5 py-2 text-right font-medium">Lost</th></tr></thead>
                    <tbody>
                      {locs.map((l) => <tr key={l.name} className="border-b border-border last:border-0"><td className="px-5 py-2">{l.name}</td><td className="px-3 py-2 text-right tabular">{l.total}</td><td className="px-3 py-2 text-right tabular">{l.open}</td><td className="px-3 py-2 text-right tabular">{l.won}</td><td className="px-5 py-2 text-right tabular">{l.lost}</td></tr>)}
                    </tbody>
                  </table>
                </div>
              </Card>
            );
          })()}
        </>
      )}
    </>
  );
}
