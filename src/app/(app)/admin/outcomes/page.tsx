import Link from "next/link";
import { Badge, Card, CardHeader, Empty, PageHeader } from "@/components/ui";
import { OutcomeDecision } from "@/components/admin/settings-forms";
import { requirePageRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { date } from "@/lib/format";
import { OPEN_STAGES } from "@/lib/stages";

export const metadata = { title: "Outcome inbox" };

const RESULT: Record<string, string> = { WON: "Won", LOST: "Lost", NO_BID: "No bid", CANCELLED: "Cancelled", AWARD_UNKNOWN: "Award notice" };

/** Win/loss/no-bid notices found in the shared mailbox, for an admin to confirm (Carrie, Oct 2: "it should know"). */
export default async function OutcomeInbox() {
  await requirePageRole("ADMIN");
  const [pending, recent, open] = await Promise.all([
    db.outcomeSuggestion.findMany({ where: { status: "PENDING" }, include: { opportunity: { select: { id: true, ideasId: true, title: true, stage: true } } }, orderBy: { createdAt: "desc" }, take: 200 }),
    db.outcomeSuggestion.findMany({ where: { status: { not: "PENDING" } }, include: { opportunity: { select: { id: true, ideasId: true } } }, orderBy: { decidedAt: "desc" }, take: 20 }),
    db.opportunity.findMany({ where: { stage: { in: OPEN_STAGES } }, select: { id: true, ideasId: true, title: true }, orderBy: { ideasId: "asc" } }),
  ]);
  const candidates = open.map((o) => ({ id: o.id, label: `${o.ideasId}: ${o.title.slice(0, 60)}` }));
  return (
    <>
      <PageHeader title="Outcome inbox" description={env.OUTCOME_MAILBOX_OWNER
        ? "Award, loss and cancellation notices found in the shared mailbox. Nothing changes until you apply it."
        : "Not set up yet: set OUTCOME_MAILBOX_OWNER to the user whose Gmail receives IDEAS notices (see docs/OPERATIONS.md)."} />
      <Card>
        <CardHeader title={`Waiting for a decision (${pending.length})`} />
        {pending.length ? (
          <ul className="divide-y divide-border">
            {pending.map((s) => (
              <li key={s.id} className="space-y-2 px-5 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge>{RESULT[s.result] ?? s.result}</Badge>
                  <span className="font-medium">{s.subject}</span>
                  <span className="text-xs text-muted-foreground">{date(s.receivedAt ?? s.createdAt)}</span>
                </div>
                <div className="text-sm text-muted-foreground">
                  {s.opportunity ? <>Matches <Link className="underline" href={`/opportunities/${s.opportunity.id}`}>{s.opportunity.ideasId}: {s.opportunity.title}</Link></> : <>No deal matched{s.ideasId ? ` IDEAS ID ${s.ideasId}` : ""}.</>}
                  {s.awardedTo && <> · Awarded to {s.awardedTo}</>}
                </div>
                <OutcomeDecision id={s.id} result={s.result} dealId={s.opportunity?.id ?? null} candidates={candidates} />
              </li>
            ))}
          </ul>
        ) : <Empty title="Nothing waiting">New notices show up here after each mailbox scan.</Empty>}
      </Card>
      {recent.length > 0 && (
        <Card className="mt-4">
          <CardHeader title="Recently decided" />
          <ul className="divide-y divide-border text-sm">
            {recent.map((s) => (
              <li key={s.id} className="flex gap-3 px-5 py-2">
                <span className="w-20 text-muted-foreground">{s.status === "APPLIED" ? "Applied" : "Dismissed"}</span>
                <span className="flex-1 truncate">{s.subject}</span>
                {s.opportunity && <Link className="underline" href={`/opportunities/${s.opportunity.id}`}>{s.opportunity.ideasId}</Link>}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
