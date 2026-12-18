import Link from "next/link";
import { Card, PageHeader } from "@/components/ui";
import { requirePageRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { inputCls } from "@/components/ui";
import { dateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata = { title: "Audit log" };

const PAGE = 100;

export default async function Audit({ searchParams }: PageProps<"/admin/audit">) {
  await requirePageRole("ADMIN");
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const q = one("q")?.slice(0, 100), actor = one("actor"), action = one("action");
  const page = Math.max(0, Number(one("page") ?? 0) || 0);
  const where = {
    ...(actor ? { actorId: actor } : {}),
    ...(action ? { action: { startsWith: action } } : {}),
    ...(q ? { summary: { contains: q, mode: "insensitive" as const } } : {}),
  };
  const [events, total, actors] = await Promise.all([
    db.auditEvent.findMany({ where, include: { actor: { select: { name: true, email: true } } }, orderBy: { createdAt: "desc" }, skip: page * PAGE, take: PAGE }),
    db.auditEvent.count({ where }),
    db.user.findMany({ select: { id: true, name: true, email: true }, orderBy: { email: "asc" } }),
  ]);
  const link = (p: number) => `?${new URLSearchParams({ ...(q ? { q } : {}), ...(actor ? { actor } : {}), ...(action ? { action } : {}), page: String(p) })}`;
  return (
    <>
      <PageHeader title="Audit log" description="Every change, sign-in, export, download, AI run and view-as, with who did it. Contents of encrypted fields are never written here." />
      <form className="mb-4 flex flex-wrap gap-2">
        <input name="q" defaultValue={q} placeholder="Search summaries" className={cn(inputCls, "w-64")} />
        <select name="actor" defaultValue={actor ?? ""} className={cn(inputCls, "w-56")}><option value="">Anyone</option>{actors.map((a) => <option key={a.id} value={a.id}>{a.name ?? a.email}</option>)}</select>
        <select name="action" defaultValue={action ?? ""} className={cn(inputCls, "w-48")}>
          <option value="">Any action</option>
          {["opportunity", "document", "note", "auth", "user", "viewas", "import", "ai", "token", "integration", "export"].map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
        <button className="h-8 rounded-md border border-border px-3 text-sm hover:bg-muted">Filter</button>
      </form>
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead><tr className="border-b border-border text-left text-muted-foreground"><th className="px-4 py-2 font-medium">When</th><th className="px-4 py-2 font-medium">Who</th><th className="px-4 py-2 font-medium">What</th><th className="px-4 py-2 font-medium">Details</th></tr></thead>
          <tbody>
            {events.map((e) => {
              const changes = e.changes && typeof e.changes === "object" && !Array.isArray(e.changes) ? Object.entries(e.changes as Record<string, { from: unknown; to: unknown }>) : [];
              return (
                <tr key={e.id} className="border-b border-border align-top last:border-0">
                  <td className="whitespace-nowrap px-4 py-2 text-xs text-muted-foreground">{dateTime(e.createdAt)}</td>
                  <td className="px-4 py-2">{e.actor?.name ?? e.actor?.email ?? "System"}</td>
                  <td className="px-4 py-2">
                    {e.entityType === "Opportunity" && e.entityId ? <Link className="hover:underline" href={`/opportunities/${e.entityId}`}>{e.summary}</Link> : e.summary}
                    <div className="text-xs text-muted-foreground">{e.action}</div>
                  </td>
                  <td className="px-4 py-2 text-xs">
                    {changes.map(([k, v]) => <div key={k}><b>{k}</b>: {String(v?.from ?? "—")} → {String(v?.to ?? "—")}</div>)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
      <div className="mt-3 flex items-center justify-between text-sm text-muted-foreground">
        <span>{total.toLocaleString()} events</span>
        <span className="flex gap-3">
          {page > 0 && <Link className="underline" href={link(page - 1)}>Newer</Link>}
          {(page + 1) * PAGE < total && <Link className="underline" href={link(page + 1)}>Older</Link>}
        </span>
      </div>
    </>
  );
}
