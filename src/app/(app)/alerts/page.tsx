import Link from "next/link";
import { getAlertRules } from "@/lib/settings";
import { AlertTriangle, Info } from "lucide-react";
import { Card, Empty, PageHeader } from "@/components/ui";
import { requirePageRole } from "@/lib/auth";
import { loadAllOpportunities } from "@/lib/data";
import { db } from "@/lib/db";
import { buildAlerts } from "@/lib/alerts";
import { coverageByOwner } from "@/lib/metrics";
import { cn } from "@/lib/format";

export const metadata = { title: "Alerts" };

export default async function Alerts({ searchParams }: PageProps<"/alerts">) {
  const user = await requirePageRole("VIEWER");
  const sp = await searchParams;
  const [rows, members] = await Promise.all([
    loadAllOpportunities(),
    db.teamMember.findMany({ where: { active: true }, select: { id: true, name: true, capacity: true } }),
  ]);
  const me = await db.user.findUnique({ where: { id: user.id }, select: { teamMemberId: true } });
  const mineOnly = sp.mine === "1" && me?.teamMemberId;
  const mine = new Set(rows.filter((r) => r.owners.some((o) => o.id === me?.teamMemberId)).map((r) => r.id));
  const alerts = buildAlerts(rows, coverageByOwner(rows, members), new Date(), await getAlertRules()).filter((a) => !mineOnly || (a.dealId && mine.has(a.dealId)));
  const groups = [
    { key: "danger", title: "Urgent" },
    { key: "warn", title: "Needs attention" },
    { key: "info", title: "Housekeeping" },
  ] as const;
  return (
    <>
      <PageHeader title="Alerts" description="Deadlines about to slip, deals nobody owns, stale work and people who are overloaded. Turn on the daily email digest in your profile."
        actions={me?.teamMemberId ? <Link className="text-sm underline" href={mineOnly ? "/alerts" : "/alerts?mine=1"}>{mineOnly ? "Show everything" : "Only my deals"}</Link> : undefined} />
      {alerts.length ? (
        <div className="space-y-4">
          {groups.map((g) => {
            const list = alerts.filter((a) => a.severity === g.key);
            if (!list.length) return null;
            return (
              <Card key={g.key}>
                <div className="px-5 pt-4 pb-2 font-semibold">{g.title} <span className="text-muted-foreground">({list.length})</span></div>
                <ul className="px-3 pb-3">
                  {list.map((a) => (
                    <li key={a.key}>
                      <Link href={a.href} className="flex gap-2 rounded-md px-2 py-1.5 hover:bg-muted">
                        {g.key === "info" ? <Info size={15} className="mt-0.5 shrink-0 text-sky-500" /> : <AlertTriangle size={15} className={cn("mt-0.5 shrink-0", g.key === "danger" ? "text-red-500" : "text-amber-500")} />}
                        {a.text}
                      </Link>
                    </li>
                  ))}
                </ul>
              </Card>
            );
          })}
        </div>
      ) : <Card><Empty title="All clear">Nothing is overdue, unowned or stale.</Empty></Card>}
    </>
  );
}
