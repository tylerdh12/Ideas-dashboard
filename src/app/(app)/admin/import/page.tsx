import { Card, CardHeader, PageHeader } from "@/components/ui";
import { ImportPanel } from "@/components/admin/client";
import { requirePageRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { dateTime } from "@/lib/format";

export const metadata = { title: "Data import" };

export default async function ImportPage() {
  await requirePageRole("ADMIN");
  const runs = await db.syncRun.findMany({ orderBy: { startedAt: "desc" }, take: 20 });
  return (
    <>
      <PageHeader title="Data import" description="Bring deals in from a CSV or the tracker sheet. The Chrome extension is the everyday way in; this is for bulk loads." />
      <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
        <ImportPanel trackerConfigured={!!env.SHEETS_CSV_URL} />
        <Card>
          <CardHeader title="Recent imports" />
          <ul className="px-5 pb-4 text-sm">
            {runs.map((r) => (
              <li key={r.id} className="border-t border-border py-2">
                <div className="font-medium">{r.source}</div>
                <div className="text-xs text-muted-foreground">{dateTime(r.startedAt)} · {r.created} new, {r.updated} updated, {r.unchanged} unchanged{Array.isArray(r.errors) && r.errors.length ? `, ${r.errors.length} problems` : ""}</div>
              </li>
            ))}
            {!runs.length && <li className="text-muted-foreground">Nothing imported yet.</li>}
          </ul>
        </Card>
      </div>
    </>
  );
}
