import Link from "next/link";
import { getAlertRules, readCounter } from "@/lib/settings";
import { AlertTriangle, CalendarClock, CheckCircle2, Hourglass, Trophy, UserX, Wallet } from "lucide-react";
import { Bars } from "@/components/charts";
import { FilterBar } from "@/components/filter-bar";
import { StageBar } from "@/components/stage-bar";
import { Card, CardHeader, Empty, PageHeader, Stat, StageBadge } from "@/components/ui";
import { loadPage } from "@/lib/data";
import { toQuery } from "@/lib/filters";
import { cn, money, pct, relDue } from "@/lib/format";
import { buildAlerts } from "@/lib/alerts";
import { bidNoBid, byAgency, coverageByOwner, deadlines, OPEN_STAGES, salesAckCounts, stageCounts, sumValue, weeklyDeadlines, winRate } from "@/lib/metrics";

export const metadata = { title: "Overview" };

export default async function Overview({ searchParams }: PageProps<"/">) {
  const { filters, all, rows, options, members } = await loadPage(searchParams);
  const open = rows.filter((r) => OPEN_STAGES.includes(r.stage));
  const openValue = sumValue(open);
  const d = deadlines(rows);
  const wr = winRate(rows);
  const counts = stageCounts(rows);
  const coverage = coverageByOwner(rows, members);
  const agencies = byAgency(rows.filter((r) => OPEN_STAGES.includes(r.stage))).slice(0, 8);
  const alerts = buildAlerts(rows, coverage, new Date(), await getAlertRules()).slice(0, 6);
  const unassignedActive = d.active.filter((r) => !r.owners.length).length;
  const awaiting = counts.SUBMITTED.count;
  const q = (extra: Record<string, string | undefined>) => toQuery(filters, extra);
  const bnb = bidNoBid(rows);
  const ack = salesAckCounts(rows.filter((r) => OPEN_STAGES.includes(r.stage)));
  const dupes = await readCounter("duplicatesSuppressed");
  const cols = options.stages.filter((s) => s.kind !== "ARCHIVED");

  return (
    <>
      <PageHeader title="Overview" description="Who is covering what, what's due, and what needs attention." />
      <FilterBar members={options.members} agencies={options.agencies} accounts={options.accounts} stages={options.stages} count={rows.length} total={all.length} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat icon={<Wallet size={14} />} label="Open pipeline" value={money(openValue.total)} sub={`${openValue.known} of ${openValue.count} open deals have a value`} href={`/opportunities${q({ stage: "open" })}`} />
        <Stat icon={<CalendarClock size={14} />} label="Proposals due in 14 days" value={d.dueSoon.length} sub="Active, not yet submitted" tone={d.dueSoon.length ? "warn" : undefined} href={`/opportunities${q({ due: "14", stage: "active" })}`} />
        <Stat icon={<AlertTriangle size={14} />} label="Overdue" value={d.overdue.length} sub={d.stale.length ? `${d.stale.length} look stale (30d+ past due, still New)` : "Past due, not submitted"} tone={d.overdue.length ? "danger" : undefined} href={`/opportunities${q({ due: "overdue", stage: "active" })}`} />
        <Stat icon={<UserX size={14} />} label="No owner" value={unassignedActive} sub="Active deals nobody owns" tone={unassignedActive ? "warn" : undefined} href={`/opportunities${q({ owner: "unassigned", stage: "active" })}`} />
        <Stat icon={<Hourglass size={14} />} label="Awaiting award" value={awaiting} sub="Submitted, no decision yet" href={`/opportunities${q({ stage: "submitted" })}`} />
        <Stat icon={<Trophy size={14} />} label="Win rate" value={pct(wr.rate)} sub={wr.decided ? `${wr.won} won of ${wr.decided} decided` : "No decided deals yet"} tone="good" href="/analytics?tab=winloss" />
      </div>
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label="Bid / no-bid" value={bnb.bidRate === null ? "—" : `${bnb.pursue} / ${bnb.noBid}`} sub={bnb.bidRate === null ? "No decisions yet" : `${pct(bnb.bidRate)} bid${bnb.reversed ? `, ${bnb.reversed} reversed to no-bid` : ""}`} href="/analytics?tab=bid" />
        <Stat label="Waiting on sales" value={ack.PENDING ?? 0} sub={`${ack.NOT_SENT ?? 0} open deals not sent to sales yet`} tone={ack.PENDING ? "warn" : undefined} href={`/opportunities${q({ ack: "PENDING" })}`} />
        <Stat label="Duplicates caught" value={dupes} sub="Notices that were already in the dashboard and got merged, not added twice" />
      </div>

      <Card className="mt-4 p-5">
        <h2 className="mb-3 font-semibold">Pipeline by stage</h2>
        <StageBar items={options.stages.map((s) => ({ stage: s, count: rows.filter((r) => r.stageKey === s.key).length }))} hrefFor={(s) => `/opportunities${q({ stage: s })}`} />
      </Card>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Coverage by owner" description="Columns are your configured stages. Active = New through Bid Prep categories. Click a name to filter the dashboard to them. Load is active deals vs. the person's capacity." />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr className="border-y border-border">
                  <th className="px-5 py-2 text-left font-medium">Owner</th>
                  <th className="px-2 py-2 text-left font-medium">Load</th>
                  {cols.map((s) => <th key={s.key} className="px-2 py-2 text-right font-medium whitespace-nowrap">{s.label}</th>)}
                  <th className="px-2 py-2 text-right font-medium">Open value</th>
                  <th className="px-2 py-2 text-right font-medium">Overdue</th>
                  <th className="px-5 py-2 text-right font-medium">Next due</th>
                </tr>
              </thead>
              <tbody>
                {coverage.filter((c) => Object.values(c.stages).some(Boolean)).map((c) => {
                  const load = c.capacity ? c.active / c.capacity : null;
                  const nd = relDue(c.nextDue);
                  return (
                    <tr key={c.id} className="border-b border-border last:border-0 hover:bg-muted/50">
                      <td className="px-5 py-2 font-medium whitespace-nowrap">
                        <Link href={q({ owner: c.id })} className={cn("hover:underline", c.id === "unassigned" && "text-amber-600 dark:text-amber-400")}>{c.name}</Link>
                      </td>
                      <td className="px-2 py-2">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-20 overflow-hidden rounded-full bg-muted">
                            <div className={cn("h-full rounded-full", load === null ? "bg-muted-foreground" : load > 1 ? "bg-red-500" : load > 0.8 ? "bg-amber-500" : "bg-primary")} style={{ width: `${Math.min(100, (load ?? Math.min(1, c.active / 40)) * 100)}%` }} />
                          </div>
                          <span className="text-xs tabular text-muted-foreground">{c.active}{c.capacity ? `/${c.capacity}` : ""}</span>
                        </div>
                      </td>
                      {cols.map((s) => (
                        <td key={s.key} className="px-2 py-2 text-right tabular">{c.byKey[s.key] || <span className="text-muted-foreground/40">·</span>}</td>
                      ))}
                      <td className="px-2 py-2 text-right tabular">{c.valueKnown ? money(c.value) : "—"}</td>
                      <td className={cn("px-2 py-2 text-right tabular", c.overdue > 0 && "font-medium text-red-600 dark:text-red-400")}>{c.overdue || "·"}</td>
                      <td className={cn("px-5 py-2 text-right whitespace-nowrap tabular", nd.tone === "warn" && "text-amber-600 dark:text-amber-400", nd.tone === "danger" && "text-red-600")}>{c.nextDue ? nd.text : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>

        <Card>
          <CardHeader title="Needs attention" action={<Link href="/alerts" className="text-xs text-primary hover:underline">All alerts</Link>} />
          {alerts.length ? (
            <ul className="space-y-1 px-3 pb-4">
              {alerts.map((a) => (
                <li key={a.key}>
                  <Link href={a.href} className="flex gap-2 rounded-md px-2 py-1.5 hover:bg-muted">
                    <AlertTriangle size={15} className={cn("mt-0.5 shrink-0", a.severity === "danger" ? "text-red-500" : a.severity === "warn" ? "text-amber-500" : "text-sky-500")} />
                    <span>{a.text}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="All clear"><CheckCircle2 className="mx-auto mt-2 text-green-500" /></Empty>
          )}
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card>
          <CardHeader title="Next deadlines" description="Active deals, soonest first" />
          {d.upcoming.length ? (
            <ul className="divide-y divide-border px-5 pb-2">
              {d.upcoming.slice(0, 8).map((r) => {
                const due = relDue(r.dueDate);
                return (
                  <li key={r.id} className="flex items-center gap-3 py-2">
                    <span className={cn("w-14 shrink-0 text-xs font-medium tabular", due.tone === "danger" ? "text-red-600" : due.tone === "warn" ? "text-amber-600" : "text-muted-foreground")}>{due.text}</span>
                    <Link href={`/opportunities/${r.id}`} className="min-w-0 flex-1">
                      <div className="truncate hover:underline">{r.title}</div>
                      <div className="truncate text-xs text-muted-foreground">{r.agencyName ?? "No agency"} · {r.owners[0]?.name ?? "Unassigned"}</div>
                    </Link>
                    <StageBadge stage={r.pstage ?? r.stage} />
                  </li>
                );
              })}
            </ul>
          ) : <Empty title="Nothing due" />}
        </Card>
        <Card>
          <CardHeader title="Deadlines by week" description="Active deals due over the next 8 weeks" />
          <div className="px-3 pb-3"><Bars data={weeklyDeadlines(rows)} x="label" series={[{ key: "count", label: "Due", color: "var(--primary)" }]} height={240} /></div>
        </Card>
        <Card>
          <CardHeader title="Open deals by agency" />
          <ul className="space-y-2.5 px-5 pb-5">
            {agencies.map((a) => (
              <li key={a.name}>
                <Link href={q({ agency: a.id ?? undefined })} className="block">
                  <div className="flex justify-between text-xs"><span className="truncate">{a.name}</span><span className="tabular text-muted-foreground">{a.open} · {a.value ? money(a.value) : "—"}</span></div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${(a.open / (agencies[0]?.open || 1)) * 100}%` }} /></div>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
