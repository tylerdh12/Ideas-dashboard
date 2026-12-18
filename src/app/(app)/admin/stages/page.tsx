import { Card, CardHeader, PageHeader } from "@/components/ui";
import { NoBidReasonEditor, StageEditor } from "@/components/admin/stage-editor";
import { requirePageRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { getNoBidOptions, getPipeline } from "@/lib/pipeline";
import { resolveStage } from "@/lib/stages";

export const metadata = { title: "Stages & no-bid reasons" };

export default async function AdminStages() {
  await requirePageRole("ADMIN");
  const [pipeline, reasons, rows] = await Promise.all([getPipeline(), getNoBidOptions(), db.opportunity.findMany({ select: { stage: true, stageKey: true } })]);
  const counts: Record<string, number> = {};
  for (const r of rows) { const k = resolveStage(pipeline, r.stage, r.stageKey).key; counts[k] = (counts[k] ?? 0) + 1; }
  return (
    <>
      <PageHeader title="Stages & no-bid reasons" description="Shape the pipeline to how the team works. Every change is in the audit log." />
      <div className="space-y-4">
        <Card>
          <CardHeader title="Pipeline stages"
            description="Add, rename, recolor, reorder or remove stages. “Counts as” tells reports and alerts what a stage means, so win rate, open pipeline and alerts stay right whatever you call it. Keep at least one stage that counts as New, Won, Lost and Archived." />
          <StageEditor initial={pipeline} counts={counts} />
        </Card>
        <Card>
          <CardHeader title="No-bid reasons" description="The picklist people choose from when they decide not to bid, and the categories on the Why we don't bid chart." />
          <NoBidReasonEditor initial={reasons} />
        </Card>
      </div>
    </>
  );
}
