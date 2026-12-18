import { PageHeader } from "@/components/ui";
import { SemanticSearch } from "@/components/semantic-search";
import { requirePageRole } from "@/lib/auth";
import { db } from "@/lib/db";

export const metadata = { title: "Search by meaning" };

export default async function Search() {
  const user = await requirePageRole("VIEWER");
  const s = await db.aiSettings.findUnique({ where: { userId: user.id }, select: { embedKeyLast4: true } });
  const indexed = await db.embedding.count();
  return (
    <>
      <PageHeader title="Search by meaning" description="Describe what you're looking for in plain words. Matches deal details, notes and the text of solicitation documents, even when the exact words differ." />
      <SemanticSearch hasKey={!!s?.embedKeyLast4} indexed={indexed} />
    </>
  );
}
