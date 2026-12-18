import { Card, CardHeader, PageHeader, Stat } from "@/components/ui";
import { RetryJob } from "@/components/admin/client";
import { policySummary } from "@/lib/ai/policy";
import { requirePageRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { dateTime } from "@/lib/format";
import { documentStorageBytes } from "@/lib/storage/postgres";

export const metadata = { title: "Storage & jobs" };

const gb = (b: number) => `${(b / 1024 ** 3).toFixed(2)} GB`;

export default async function Storage() {
  await requirePageRole("ADMIN");
  const [docBytes, dbSize, docCount, vectors, jobs, failed] = await Promise.all([
    documentStorageBytes(),
    db.$queryRawUnsafe<{ size: bigint }[]>("SELECT pg_database_size(current_database()) AS size").then((r) => Number(r[0]?.size ?? 0)),
    db.document.count(),
    db.embedding.count(),
    db.job.groupBy({ by: ["status"], _count: true }),
    db.job.findMany({ where: { status: "FAILED" }, orderBy: { updatedAt: "desc" }, take: 25 }),
  ]);
  const warn = dbSize > env.STORAGE_WARN_GB * 1024 ** 3;
  const policy = policySummary();
  const count = (s: string) => jobs.find((j) => j.status === s)?._count ?? 0;
  return (
    <>
      <PageHeader title="Storage & jobs" description="How full the database is, background work, and the AI model policy." />
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Whole database" value={gb(dbSize)} sub={`warning at ${env.STORAGE_WARN_GB} GB`} tone={warn ? "danger" : undefined} />
          <Stat label="Stored documents" value={env.STORAGE_BACKEND === "postgres" ? gb(docBytes) : "in " + env.STORAGE_BACKEND} sub={`${docCount} files, encrypted`} />
          <Stat label="Search index" value={vectors.toLocaleString()} sub={`passages, about ${gb(vectors * 3200)}`} />
          <Stat label="Background jobs" value={`${count("QUEUED")} waiting`} sub={`${count("RUNNING")} running, ${count("FAILED")} failed`} tone={count("FAILED") ? "warn" : undefined} />
        </div>
        {warn && <Card className="border-red-500/40 p-4 text-sm text-red-700 dark:text-red-300">The database is past {env.STORAGE_WARN_GB} GB. Plan to raise the plan size, or move documents to S3 (STORAGE_BACKEND=s3).</Card>}
        <Card>
          <CardHeader title="AI model policy" description="Set by the server admin. Deal data only goes to approved providers and models." />
          <dl className="grid gap-2 px-5 pb-4 text-sm md:grid-cols-3">
            <div><dt className="text-muted-foreground">Providers</dt><dd>{policy.providers.join(", ")}</dd></div>
            <div><dt className="text-muted-foreground">Text models</dt><dd><code>{policy.textModels}</code></dd></div>
            <div><dt className="text-muted-foreground">Embedding models</dt><dd><code>{policy.embedModels}</code></dd></div>
          </dl>
        </Card>
        <Card>
          <CardHeader title="Failed jobs" description="Google copies, sheet mirror updates and search indexing retry on their own 8 times before landing here." />
          <ul className="px-5 pb-4 text-sm">
            {failed.map((j) => (
              <li key={j.id} className="flex items-center justify-between gap-3 border-t border-border py-2">
                <div className="min-w-0"><div className="font-medium">{j.kind}</div><div className="truncate text-xs text-muted-foreground">{dateTime(j.updatedAt)} · {j.lastError?.slice(0, 200)}</div></div>
                <RetryJob id={j.id} />
              </li>
            ))}
            {!failed.length && <li className="text-muted-foreground">None.</li>}
          </ul>
        </Card>
      </div>
    </>
  );
}
