import { Card, PageHeader } from "@/components/ui";
import { DealForm } from "@/components/deal/deal-form";
import { createOpportunity } from "@/app/actions/opportunity";
import { requirePageRole } from "@/lib/auth";
import { db } from "@/lib/db";

export const metadata = { title: "Add opportunity" };

export default async function NewOpportunity() {
  await requirePageRole("EDITOR");
  const agencies = await db.agency.findMany({ orderBy: { name: "asc" }, select: { name: true } });
  return (
    <>
      <PageHeader title="Add opportunity" description="For notices that didn't come in through the browser extension or the tracker sync." />
      <Card className="p-5">
        <DealForm action={createOpportunity} agencies={agencies.map((a) => a.name)} submitLabel="Create opportunity" isNew />
      </Card>
    </>
  );
}
