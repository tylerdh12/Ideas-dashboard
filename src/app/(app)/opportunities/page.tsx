import Link from "next/link";
import { ArrowDown, ArrowUp, GitCompare, Plus } from "lucide-react";
import { Badge, Button, Card, Empty, LinkButton, PageHeader, StageBadge } from "@/components/ui";
import { FilterBar } from "@/components/filter-bar";
import { loadPage } from "@/lib/data";
import { can, currentUser } from "@/lib/auth";
import { cn, date, money, relDue } from "@/lib/format";
import { toQuery } from "@/lib/filters";
import { STAGE_GROUPS, STAGES } from "@/lib/stages";

export const metadata = { title: "Opportunities" };

const COLS = [
  { key: "ideasId", label: "IDEAS ID" },
  { key: "title", label: "Title" },
  { key: "agency", label: "Agency" },
  { key: "stage", label: "Stage" },
  { key: "owner", label: "Owner" },
  { key: "next", label: "Next action" },
  { key: "value", label: "Est. value", right: true },
  { key: "due", label: "Due", right: true },
] as const;
type SortKey = (typeof COLS)[number]["key"];

export default async function Opportunities({ searchParams }: PageProps<"/opportunities">) {
  const sp = await searchParams;
  const { filters, all, rows, options } = await loadPage(Promise.resolve(sp));
  const user = await currentUser();
  const sort = (COLS.some((c) => c.key === sp.sort) ? sp.sort : "due") as SortKey;
  const dir = sp.dir === "desc" ? -1 : 1;
  const val = (r: (typeof rows)[number]): string | number => {
    switch (sort) {
      case "ideasId": return r.ideasId;
      case "title": return r.title.toLowerCase();
      case "agency": return r.agencyName?.toLowerCase() ?? "~";
      case "stage": return STAGES.indexOf(r.stage);
      case "owner": return r.owners[0]?.name.toLowerCase() ?? "~";
      case "next": return r.openTasks[0]?.dueDate ? +r.openTasks[0].dueDate : Number.MAX_SAFE_INTEGER;
      case "value": return r.value ?? -1;
      case "due": return r.dueDate ? +r.dueDate : Number.MAX_SAFE_INTEGER;
    }
  };
  const sorted = [...rows].sort((a, b) => (val(a) < val(b) ? -dir : val(a) > val(b) ? dir : 0));
  const group = filters.stage && STAGE_GROUPS[filters.stage];
  const title = group ? group.label : "Opportunities";

  return (
    <>
      <PageHeader
        title={title === "Pursuits" ? "Pursuits" : "Opportunities"}
        description={group ? `${group.label}: ${group.stages.length} stages` : "Every solicitation, filterable and sortable. Select deals to compare them side by side."}
        actions={can(user?.role, "EDITOR") && <LinkButton href="/opportunities/new" variant="primary"><Plus size={14} /> Add opportunity</LinkButton>}
      />
      <FilterBar members={options.members} agencies={options.agencies} accounts={options.accounts} count={rows.length} total={all.length} />
      <form action="/compare" method="get">
        <Card className="overflow-x-auto">
          {sorted.length ? (
            <table className="w-full text-sm">
              <thead className="text-xs text-fg-muted">
                <tr className="border-b border-border">
                  <th className="w-8 px-3 py-2" />
                  {COLS.map((c) => {
                    const active = sort === c.key;
                    const nextDir = active && dir === 1 ? "desc" : "asc";
                    return (
                      <th key={c.key} className={cn("px-3 py-2 font-medium", "right" in c && c.right ? "text-right" : "text-left")}>
                        <Link href={`/opportunities${toQuery(filters, { sort: c.key, dir: nextDir })}`} className="inline-flex items-center gap-1 hover:text-fg">
                          {c.label}
                          {active && (dir === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                        </Link>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {sorted.map((r) => {
                  const due = relDue(r.dueDate);
                  return (
                    <tr key={r.id} className="border-b border-border last:border-0 hover:bg-muted/50">
                      <td className="px-3 py-2"><input type="checkbox" name="id" value={r.id} aria-label={`Select ${r.ideasId}`} /></td>
                      <td className="px-3 py-2 font-mono text-xs whitespace-nowrap">{r.ideasId}</td>
                      <td className="max-w-md px-3 py-2">
                        <Link href={`/opportunities/${r.id}`} className="font-medium hover:underline">{r.title}</Link>
                        {r.triagedAt === null && <Badge className="ml-2 border-sky-300 text-sky-700 dark:text-sky-300">New notice</Badge>}
                        {r.needsReReview && <Badge className="ml-2 border-amber-400 text-amber-700 dark:text-amber-300">Re-review</Badge>}
                        {r.containsCui && <Badge className="ml-2 border-red-400 text-red-700 dark:text-red-300">CUI</Badge>}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap text-fg-muted">{r.agencyName ?? "—"}</td>
                      <td className="px-3 py-2"><StageBadge stage={r.stage} /></td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {r.owners.length ? r.owners.map((o) => o.name).join(", ") : <span className="text-amber-600 dark:text-amber-400">Unassigned</span>}
                      </td>
                      <td className="max-w-56 px-3 py-2 text-xs">
                        {r.openTasks[0] ? (
                          <>
                            <div className="truncate" title={r.openTasks[0].title}>{r.openTasks[0].title}</div>
                            <div className={cn("text-fg-muted", r.openTasks[0].dueDate && r.openTasks[0].dueDate < new Date() && "font-medium text-red-600")}>
                              {r.openTasks[0].owner?.name ?? "Unassigned"}{r.openTasks[0].dueDate ? ` · ${date(r.openTasks[0].dueDate)}` : ""}
                              {r.openTasks.length > 1 ? ` · +${r.openTasks.length - 1}` : ""}
                            </div>
                          </>
                        ) : <span className="text-fg-muted">—</span>}
                      </td>
                      <td className="px-3 py-2 text-right tabular whitespace-nowrap">{money(r.value)}</td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <div className="tabular">{date(r.dueDate)}</div>
                        {r.dueDate && ["NEW", "UNDER_REVIEW", "STRATEGY", "PURSUING", "BID_PREP"].includes(r.stage) && (
                          <div className={cn("text-xs", due.tone === "danger" ? "text-red-600" : due.tone === "warn" ? "text-amber-600" : "text-fg-muted")}>{due.text}</div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <Empty title="No opportunities match these filters">Clear a filter or two to see more.</Empty>
          )}
        </Card>
        {sorted.length > 1 && (
          <div className="sticky bottom-4 mt-3 flex justify-end">
            <Button variant="primary" type="submit" className="shadow-lg"><GitCompare size={14} /> Compare selected</Button>
          </div>
        )}
      </form>
    </>
  );
}
