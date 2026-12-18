import Link from "next/link";
import { ArrowDown, ArrowUp, GitCompare, Plus } from "lucide-react";
import { Badge, Button, Card, Empty, LinkButton, PageHeader, StageBadge } from "@/components/ui";
import { FilterBar } from "@/components/filter-bar";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { loadPage } from "@/lib/data";
import { can, currentUser } from "@/lib/auth";
import { cn, date, money, relDue } from "@/lib/format";
import { toQuery } from "@/lib/filters";
import { STAGE_GROUPS, stageOrder } from "@/lib/stages";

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
      case "stage": return stageOrder(options.stages, r.stageKey);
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
      <FilterBar members={options.members} agencies={options.agencies} accounts={options.accounts} stages={options.stages} count={rows.length} total={all.length} />
      <form action="/compare" method="get">
        <Card className="overflow-hidden">
          {sorted.length ? (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-8"><span className="sr-only">Select</span></TableHead>
                  {COLS.map((c) => {
                    const active = sort === c.key;
                    const nextDir = active && dir === 1 ? "desc" : "asc";
                    return (
                      <TableHead key={c.key} aria-sort={active ? (dir === 1 ? "ascending" : "descending") : undefined} className={cn("right" in c && c.right && "text-right")}>
                        <Link href={`/opportunities${toQuery(filters, { sort: c.key, dir: nextDir })}`} className="inline-flex items-center gap-1 hover:text-foreground">
                          {c.label}
                          {active && (dir === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                        </Link>
                      </TableHead>
                    );
                  })}
                </TableRow>
              </TableHeader>
              <TableBody>
                {sorted.map((r) => {
                  const due = relDue(r.dueDate);
                  return (
                    <TableRow key={r.id}>
                      <TableCell className=""><input type="checkbox" name="id" value={r.id} aria-label={`Select ${r.ideasId}`} /></TableCell>
                      <TableCell className="font-mono text-xs whitespace-nowrap">{r.ideasId}</TableCell>
                      <TableCell className="max-w-md">
                        <Link href={`/opportunities/${r.id}`} className="font-medium hover:underline">{r.title}</Link>
                        {r.triagedAt === null && <Badge className="ml-2 border-sky-300 text-sky-700 dark:text-sky-300">New notice</Badge>}
                        {r.needsReReview && <Badge className="ml-2 border-amber-400 text-amber-700 dark:text-amber-300">Re-review</Badge>}
                        {r.containsCui && <Badge className="ml-2 border-red-400 text-red-700 dark:text-red-300">CUI</Badge>}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground">{r.agencyName ?? "—"}</TableCell>
                      <TableCell className=""><StageBadge stage={r.pstage} /></TableCell>
                      <TableCell className="whitespace-nowrap">
                        {r.owners.length ? r.owners.map((o) => o.name).join(", ") : <span className="text-amber-600 dark:text-amber-400">Unassigned</span>}
                      </TableCell>
                      <TableCell className="max-w-56 text-xs">
                        {r.openTasks[0] ? (
                          <>
                            <div className="truncate" title={r.openTasks[0].title}>{r.openTasks[0].title}</div>
                            <div className={cn("text-muted-foreground", r.openTasks[0].dueDate && r.openTasks[0].dueDate < new Date() && "font-medium text-red-600")}>
                              {r.openTasks[0].owner?.name ?? "Unassigned"}{r.openTasks[0].dueDate ? ` · ${date(r.openTasks[0].dueDate)}` : ""}
                              {r.openTasks.length > 1 ? ` · +${r.openTasks.length - 1}` : ""}
                            </div>
                          </>
                        ) : <span className="text-muted-foreground">—</span>}
                      </TableCell>
                      <TableCell className="text-right tabular whitespace-nowrap">{money(r.value)}</TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        <div className="tabular">{date(r.dueDate)}</div>
                        {r.dueDate && ["NEW", "UNDER_REVIEW", "STRATEGY", "PURSUING", "BID_PREP"].includes(r.stage) && (
                          <div className={cn("text-xs", due.tone === "danger" ? "text-red-600" : due.tone === "warn" ? "text-amber-600" : "text-muted-foreground")}>{due.text}</div>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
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
