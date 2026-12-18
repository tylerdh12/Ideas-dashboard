import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ArrowLeft, ExternalLink, FileText, Lock, ShieldCheck } from "lucide-react";
import { Badge, Card, CardHeader, Empty, StageBadge, LinkTabs } from "@/components/ui";
import { DealForm } from "@/components/deal/deal-form";
import { AiPanel } from "@/components/deal/ai-panel";
import {
  DocActions, GeminiNotes, NoteForm, OutcomeForm, OwnersEditor, ReviewScheduler, Scorecard, StageSelect, UploadForm, WorkspaceButtons,
} from "@/components/deal/client-bits";
import { updateOpportunity } from "@/app/actions/opportunity";
import { DocCuiToggle, HandoffButtons, LinkForm, LinkRow, ReReviewButton, SalesAckForm, TaskForm, TaskRow } from "@/components/deal/workflow-bits";
import { amendmentLabel } from "@/lib/ideas-id";
import { labelsOf } from "@/lib/no-bid";
import { phaseOf, resolveStage, SOLICITATION_PHASES } from "@/lib/stages";
import { getNoBidOptions, getPipeline } from "@/lib/pipeline";
import { aiEnabled } from "@/lib/ai";
import { can, requirePageRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { similarDecided } from "@/lib/semantic";
import { env } from "@/lib/env";
import { cn, date, dateTime, money, relDue } from "@/lib/format";
import { riskFor } from "@/lib/metrics";
import { STAGE_META } from "@/lib/stages";
import { toNum } from "@/lib/format";

const TABS = [
  { key: "details", label: "Details" },
  { key: "decision", label: "Go / no-go" },
  { key: "tasks", label: "Tasks" },
  { key: "handoff", label: "Sales & hand-off" },
  { key: "amendments", label: "Amendments & links" },
  { key: "documents", label: "Documents" },
  { key: "notes", label: "Notes & meetings" },
  { key: "ai", label: "AI assist" },
  { key: "history", label: "History" },
] as const;

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");

export async function generateMetadata({ params }: PageProps<"/opportunities/[id]">) {
  const { id } = await params;
  const d = await db.opportunity.findUnique({ where: { id }, select: { ideasId: true } });
  return { title: d?.ideasId ?? "Opportunity" };
}

export default async function Deal({ params, searchParams }: PageProps<"/opportunities/[id]">) {
  const user = await requirePageRole("VIEWER");
  const { id } = await params;
  const sp = await searchParams;
  const tab = TABS.find((t) => t.key === sp.tab)?.key ?? "details";
  const d = await db.opportunity.findUnique({
    where: { id },
    include: {
      agency: true,
      owners: { include: { teamMember: true }, orderBy: { isLead: "desc" } },
      documents: { orderBy: { createdAt: "desc" } },
      notes: { include: { author: true }, orderBy: { createdAt: "desc" } },
      stageChanges: { include: { changedBy: true }, orderBy: { changedAt: "desc" } },
      tasks: { include: { owner: true }, orderBy: [{ status: "asc" }, { dueDate: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }] },
      amendments: { orderBy: { number: "desc" } },
      linksFrom: { include: { to: { select: { id: true, ideasId: true, title: true } } } },
      linksTo: { include: { from: { select: { id: true, ideasId: true, title: true } } } },
    },
  });
  if (!d) notFound();
  const editor = can(user.role, "EDITOR");
  const pipeline = await getPipeline();
  const pstage = resolveStage(pipeline, d.stage, d.stageKey);
  const stageLabel = (key: string | null, kind: keyof typeof STAGE_META) => pipeline.find((p) => p.key === key)?.label ?? STAGE_META[kind].label;
  const noBidOptions = await getNoBidOptions();
  const noBidLabels = labelsOf(noBidOptions);
  const similar = tab === "ai" ? await (async () => {
    const hits = await similarDecided(d.id, 6);
    const rows = await db.opportunity.findMany({ where: { id: { in: hits.map((h) => h.id) } }, select: { id: true, title: true, stage: true } });
    return hits.flatMap((h) => { const r = rows.find((x) => x.id === h.id); return r ? [{ ...r, score: h.score }] : []; });
  })() : [];
  const [members, agencies, audits, integration] = await Promise.all([
    db.teamMember.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.agency.findMany({ orderBy: { name: "asc" }, select: { name: true } }),
    tab === "history" ? db.auditEvent.findMany({ where: { entityId: d.id }, include: { actor: true }, orderBy: { createdAt: "desc" }, take: 100 }) : Promise.resolve([]),
    db.userIntegration.findUnique({ where: { userId_kind: { userId: user.id, kind: "WORKSPACES_DRIVE" } }, select: { id: true } }),
  ]);
  const workspaces = Boolean(env.WORKSPACES_ACTIONS_URL && integration);
  const value = toNum(d.estimatedValue);
  const due = relDue(d.dueDate);
  const risk = riskFor({ ...d, value, agencyName: d.agency?.name ?? null, owners: d.owners.map((o) => ({ id: o.teamMemberId, name: o.teamMember.name, isLead: o.isLead })) });
  const scores = [d.scoreCustomer, d.scoreTechnical, d.scoreCompetitive, d.scorePrice, d.scoreCapacity];
  const scoreTotal = scores.every((s) => s != null) ? scores.reduce((a, b) => a! + b!, 0) : null;
  const links = [
    ...d.linksFrom.map((l) => ({ id: l.id, otherId: l.to.id, ideasId: l.to.ideasId, title: l.to.title, kind: l.kind, mustWinTogether: l.mustWinTogether })),
    ...d.linksTo.map((l) => ({ id: l.id, otherId: l.from.id, ideasId: l.from.ideasId, title: l.from.title, kind: l.kind, mustWinTogether: l.mustWinTogether })),
  ];
  const openTasks = d.tasks.filter((t) => t.status === "OPEN").length;
  const today = new Date(new Date().toDateString());
  const official = Boolean(d.crmOpportunityId && d.engagementScriptId);
  let brief = null;
  try { brief = d.aiBrief ? JSON.parse(d.aiBrief) : null; } catch { brief = null; }

  return (
    <>
      <Link href="/opportunities" className="mb-3 inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"><ArrowLeft size={14} /> Opportunities</Link>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="font-mono">{d.ideasId}</span>
            {d.tsrNumber && <span>TSR {d.tsrNumber}</span>}
            <Badge>{d.source.toLowerCase()}</Badge>
            {d.triagedAt === null && <Badge className="border-sky-300 text-sky-700 dark:text-sky-300">In intake queue</Badge>}
            {d.crmOpportunityId && <Badge title="Salesforce / Dynamics opportunity ID">Opp ID {d.crmOpportunityId}</Badge>}
            {official && <Badge className="border-green-400 text-green-700 dark:text-green-300">Official</Badge>}
            {d.taskAccepted && <Badge className="border-green-400 text-green-700 dark:text-green-300">Task accepted{d.taskAcceptedBy ? ` (${d.taskAcceptedBy})` : ""}</Badge>}
            {d.solicitationPhase && <Badge>{SOLICITATION_PHASES.find((p) => p.key === d.solicitationPhase)?.label}</Badge>}
            {d.lpta && <Badge>LPTA</Badge>}
            {d.eInvoicing && <Badge>E-invoicing</Badge>}
            {d.containsCui && <Badge className="border-red-400 text-red-700 dark:text-red-300"><Lock size={10} className="mr-1 inline" />CUI</Badge>}
            {d.amendments.length > 0 && <Link href="?tab=amendments" className="underline">{d.amendments.length} amendment{d.amendments.length === 1 ? "" : "s"}</Link>}
            {d.sourceUrl && /^https:\/\//.test(d.sourceUrl) && (
              <a href={d.sourceUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 underline">IDEAS notice <ExternalLink size={11} /></a>
            )}
          </div>
          <h1 className="mt-1 text-xl font-semibold tracking-tight">{d.title}</h1>
          <p className="mt-0.5 text-muted-foreground">
            {d.agency?.name ?? "No agency"}{d.userAgency && d.userAgency !== d.agency?.name ? ` for ${d.userAgency}` : ""}{d.contractingOffice ? ` · ${d.contractingOffice}` : ""}
            {(d.locationBase || d.locationCity || d.locationState) && <> · {[d.locationBase, d.locationCity, d.locationState].filter(Boolean).join(", ")}{d.locationNeedsReview && <span className="ml-1 text-amber-600"> (location needs review)</span>}</>}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">Phase: {phaseOf(d.stage).label}</p>
        </div>
        <div className="flex items-center gap-2">
          {editor ? <StageSelect id={d.id} stage={pstage.key} stages={pipeline} /> : <StageBadge stage={pstage} />}
        </div>
      </div>

      {d.needsReReview && (
        <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
          <AlertTriangle size={16} /> <span className="flex-1">This was a no-bid. {d.reReviewReason ?? "An amendment changed it."} Take another look.</span>
          {editor && <ReReviewButton id={d.id} />}
          {editor && <Link href="?tab=decision" className="underline">Change the decision</Link>}
        </div>
      )}
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Card className="p-3"><div className="text-xs text-muted-foreground">Est. value</div><div className="mt-1 font-semibold tabular">{money(value)}</div></Card>
        <Card className="p-3"><div className="text-xs text-muted-foreground">Proposal due</div><div className="mt-1 font-semibold">{date(d.dueDate)}</div>
          {d.dueDate && <div className={cn("text-xs", due.tone === "danger" ? "text-red-600" : due.tone === "warn" ? "text-amber-600" : "text-muted-foreground")}>{due.text}</div>}
          {(d.internalDueDate || d.legalReviewDate) && <div className="mt-1 text-xs text-muted-foreground">{d.internalDueDate && <>Internal {date(d.internalDueDate)}</>}{d.internalDueDate && d.legalReviewDate && " · "}{d.legalReviewDate && <>Legal {date(d.legalReviewDate)}</>}</div>}</Card>
        <Card className="p-3"><div className="text-xs text-muted-foreground">Decision</div><div className="mt-1 font-semibold">{d.decision === "UNDECIDED" ? "Undecided" : d.decision === "PURSUE" ? "Pursue" : "No bid"}</div>
          {d.decision === "NO_BID" && d.noBidReasons.length > 0 && <div className="truncate text-xs text-muted-foreground" title={d.noBidReasons.map((r) => noBidLabels[r] ?? r).join(", ")}>{d.noBidReasons.map((r) => noBidLabels[r] ?? r).join(", ")}</div>}
          {d.reversedToNoBid && <div className="text-xs text-amber-600">Changed from pursue</div>}</Card>
        <Card className="p-3"><div className="text-xs text-muted-foreground">Go/no-go score</div><div className="mt-1 font-semibold">{scoreTotal == null ? "Not scored" : `${scoreTotal} / 25`}</div></Card>
        <Card className="p-3"><div className="text-xs text-muted-foreground">Risk</div><div className={cn("mt-1 font-semibold", risk.level === "High" ? "text-red-600" : risk.level === "Medium" ? "text-amber-600" : "text-green-600")}>{risk.level}</div>
          <div className="truncate text-xs text-muted-foreground" title={risk.reasons.map((r) => r.label).join(", ")}>{risk.reasons[0]?.label ?? "Nothing flagged"}</div></Card>
      </div>

      <Card className="mb-4 p-4">
        <div className="mb-2 text-xs font-medium text-muted-foreground">Owners</div>
        <OwnersEditor id={d.id} members={members} current={d.owners.map((o) => ({ id: o.teamMemberId, isLead: o.isLead }))} disabled={!editor} />
        {d.ownerRaw && <p className="mt-2 text-xs text-muted-foreground">Tracker said: “{d.ownerRaw}”</p>}
        <div className="mt-3 border-t border-border pt-3">
          <WorkspaceButtons id={d.id} hasDue={!!d.dueDate} folderUrl={d.driveFolderUrl} connected={workspaces} />
        </div>
      </Card>

      <LinkTabs label="Deal sections" active={tab} tabs={TABS.filter((t) => t.key !== "ai" || aiEnabled).map((t) => ({
        key: t.key, href: `?tab=${t.key}`,
        label: <>{t.label}{t.key === "tasks" && openTasks ? ` (${openTasks})` : ""}{t.key === "documents" && d.documents.length ? ` (${d.documents.length})` : ""}{t.key === "notes" && d.notes.length ? ` (${d.notes.length})` : ""}</>,
      }))} />

      {tab === "details" && (
        <Card className="p-5">
          {d.lockedFields.length > 0 && <p className="mb-4 text-xs text-muted-foreground">Edited here, so tracker syncs won’t overwrite: {d.lockedFields.join(", ")}</p>}
          <DealForm
            action={updateOpportunity.bind(null, d.id)}
            agencies={agencies.map((a) => a.name)}
            submitLabel="Save changes"
            readOnly={!editor}
            values={{
              ideasId: d.ideasId, title: d.title, tsrNumber: d.tsrNumber ?? "", description: d.description ?? "", agency: d.agency?.name ?? "",
              contractingOffice: d.contractingOffice ?? "", estimatedValue: value == null ? "" : String(value), dueDate: day(d.dueDate), closeDate: day(d.closeDate),
              psmEmail: d.psmEmail ?? "", priority: d.priority ?? "", probability: d.probability == null ? "" : String(d.probability), incumbent: d.incumbent ?? "",
              contractVehicle: d.contractVehicle ?? "", setAside: d.setAside ?? "", competitors: d.competitors ?? "", bidStrategy: d.bidStrategy ?? "", internalNotes: d.internalNotes ?? "",
              crmOpportunityId: d.crmOpportunityId ?? "", engagementScriptId: d.engagementScriptId ?? "", solicitationPhase: d.solicitationPhase ?? "",
              rfpReleaseDate: day(d.rfpReleaseDate), issuedDate: day(d.issuedDate), internalDueDate: day(d.internalDueDate), legalReviewDate: day(d.legalReviewDate),
              userAgency: d.userAgency ?? "", account: d.account ?? "", locationBase: d.locationBase ?? "", locationCity: d.locationCity ?? "", locationState: d.locationState ?? "",
              taskAcceptedBy: d.taskAcceptedBy ?? "", lpta: d.lpta, eInvoicing: d.eInvoicing, containsCui: d.containsCui, locationNeedsReview: d.locationNeedsReview, taskAccepted: d.taskAccepted,
            }}
          />
        </Card>
      )}

      {tab === "decision" && (
        <div className="space-y-4">
          <Card>
            <CardHeader title="Qualification scorecard" description="Score each factor 1 to 5, then decide. Compare deals side by side from the Opportunities list." />
            <div className="px-5 pb-5">
              <Scorecard id={d.id} disabled={!editor} values={{
                scoreCustomer: d.scoreCustomer, scoreTechnical: d.scoreTechnical, scoreCompetitive: d.scoreCompetitive, scorePrice: d.scorePrice,
                scoreCapacity: d.scoreCapacity, decision: d.decision, decisionRationale: d.decisionRationale,
              }} noBidReasons={d.noBidReasons} noBidOther={d.noBidOther} options={noBidOptions} />
              {d.decisionAt && <p className="mt-3 text-xs text-muted-foreground">Decision recorded {dateTime(d.decisionAt)}</p>}
            </div>
          </Card>
          {editor && workspaces && (
            <Card className="p-5"><ReviewScheduler id={d.id} /></Card>
          )}
          {(["SUBMITTED", "WON", "LOST"] as string[]).includes(d.stage) && (
            <Card>
              <CardHeader title="Award outcome" description="Recording why we won or lost is what makes the win/loss report useful." />
              <div className="px-5 pb-5">
                {editor ? <OutcomeForm id={d.id} values={{ outcomeReason: d.outcomeReason, awardedTo: d.awardedTo, awardValue: toNum(d.awardValue), stage: d.stage, lessonsLearned: d.lessonsLearned }} />
                  : <><p>{d.outcomeReason ?? "No outcome recorded yet."}</p>{d.lessonsLearned && <p className="mt-2 text-muted-foreground"><span className="font-medium">Lessons learned:</span> {d.lessonsLearned}</p>}</>}
              </div>
            </Card>
          )}
        </div>
      )}

      {tab === "tasks" && (
        <Card>
          <CardHeader title="Tasks" description="Who is doing what, by when. Several can run at once (technical, pricing, legal)." />
          {editor && <div className="px-5 pb-4"><TaskForm id={d.id} members={members} /></div>}
          {d.tasks.length ? (
            <ul>{d.tasks.map((t) => <TaskRow key={t.id} editable={editor} task={{ id: t.id, title: t.title, status: t.status, dueDate: t.dueDate ? day(t.dueDate) : null, owner: t.owner?.name ?? null, late: Boolean(t.dueDate && t.dueDate < today) }} />)}</ul>
          ) : <Empty title="No tasks yet" />}
        </Card>
      )}

      {tab === "handoff" && (
        <div className="space-y-4">
          <Card>
            <CardHeader title="Sales follow-up" description={`Record whether the salesperson picked it up. Unanswered deals are flagged after a few days (Admin > Alert rules).${d.sentToSalesAt ? ` Sent ${date(d.sentToSalesAt)}.` : ""}${d.salesAckAt ? ` Answered ${date(d.salesAckAt)}.` : ""}`} />
            <div className="px-5 pb-5"><SalesAckForm id={d.id} disabled={!editor} values={{ status: d.salesAck, by: d.salesAckBy, reason: d.salesDeclineReason }} /></div>
          </Card>
          <Card>
            <CardHeader title="Hand-off emails" description="Uses the Sales and Contracts templates an admin set up. Drafting the Sales email starts the acknowledgment clock." />
            <div className="px-5 pb-5">{editor ? <HandoffButtons id={d.id} connected={workspaces} /> : <p className="text-muted-foreground">Users can draft hand-off emails.</p>}</div>
          </Card>
        </div>
      )}

      {tab === "amendments" && (
        <div className="space-y-4">
          <Card>
            <CardHeader title="Amendments" description="Captured or typed amendment numbers (…-0001) land here with what they changed. Changes copy onto the deal unless someone edited that field here." />
            {d.amendments.length ? (
              <ul>{d.amendments.map((a) => {
                const ch = (a.changes ?? {}) as Record<string, { from: unknown; to: unknown; applied: boolean }>;
                return (
                  <li key={a.id} className="border-t border-border px-5 py-3 text-sm">
                    <div className="flex items-center gap-2"><span className="font-medium">{amendmentLabel(a.number)}</span><span className="font-mono text-xs text-muted-foreground">{a.ideasId}</span><span className="ml-auto text-xs text-muted-foreground">{dateTime(a.createdAt)}</span></div>
                    {Object.keys(ch).length ? (
                      <ul className="mt-1 text-xs">{Object.entries(ch).map(([k, v]) => <li key={k}><span className="text-muted-foreground">{k}:</span> {String(v.from ?? "blank")} → <span className="font-medium">{String(v.to ?? "blank")}</span>{!v.applied && <span className="text-amber-600"> (not applied: edited here)</span>}</li>)}</ul>
                    ) : <p className="mt-1 text-xs text-muted-foreground">No field changes captured.</p>}
                  </li>
                );
              })}</ul>
            ) : <Empty title="No amendments">Add one by capturing the amendment page with the extension, or type its number (with -0001) on Add opportunity.</Empty>}
          </Card>
          <Card>
            <CardHeader title="Related opportunities" description="Link paired TSRs that are awarded together, or any related deals." />
            {editor && <div className="px-5 pb-4"><LinkForm id={d.id} /></div>}
            {links.length ? <ul>{links.map((l) => <LinkRow key={l.id} link={l} editable={editor} />)}</ul> : <Empty title="No linked deals" />}
          </Card>
        </div>
      )}

      {tab === "documents" && (
        <Card>
          <CardHeader title="Solicitation documents" description={workspaces ? "Each file is also copied into the deal's Google Drive folder as a Google Doc so Gemini can read it." : "Captured by the browser extension or uploaded here."} />
          {editor && <div className="px-5 pb-4"><UploadForm id={d.id} maxMb={env.MAX_UPLOAD_MB} /></div>}
          {d.documents.length ? (
            <table className="w-full text-sm">
              <tbody>
                {d.documents.map((doc) => (
                  <tr key={doc.id} className="border-t border-border">
                    <td className="px-5 py-2"><a href={`/api/documents/${doc.id}`} className="inline-flex items-center gap-2 font-medium hover:underline"><FileText size={14} /> {doc.fileName}</a></td>
                    <td className="px-3 py-2 text-xs text-muted-foreground whitespace-nowrap">{Math.ceil(doc.sizeBytes / 1024).toLocaleString()} KB</td>
                    <td className="px-3 py-2 text-xs whitespace-nowrap">
                      {doc.scanStatus === "CLEAN" ? <span className="inline-flex items-center gap-1 text-green-600"><ShieldCheck size={12} /> scanned</span> : <span className="text-muted-foreground">{doc.scanStatus.toLowerCase()}</span>}
                    </td>
                    <td className="px-3 py-2 text-xs text-muted-foreground whitespace-nowrap">{dateTime(doc.createdAt)}</td>
                    <td className="px-3 py-2">{editor ? <DocCuiToggle docId={doc.id} cui={doc.cui} /> : doc.cui ? <span className="text-xs text-red-600">CUI</span> : null}</td>
                    <td className="px-5 py-2">{editor && <DocActions docId={doc.id} canCopy={workspaces && !doc.cui && !d.containsCui} driveUrl={doc.driveUrl} driveError={doc.driveError} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <Empty title="No documents yet">Use the browser extension on the IDEAS notice, or upload files here.</Empty>}
        </Card>
      )}

      {tab === "notes" && (
        <div className="space-y-4">
          {editor && <Card className="p-5"><NoteForm id={d.id} /></Card>}
          {editor && workspaces && <Card className="p-5"><GeminiNotes id={d.id} /></Card>}
          <Card>
            {d.notes.length ? d.notes.map((n) => (
              <div key={n.id} className="border-b border-border px-5 py-3 last:border-0">
                <div className="mb-1 text-xs text-muted-foreground">{n.author?.name ?? n.author?.email ?? "Someone"} · {dateTime(n.createdAt)}</div>
                <p className="whitespace-pre-wrap">{n.body}</p>
              </div>
            )) : <Empty title="No notes yet" />}
          </Card>
        </div>
      )}

      {tab === "ai" && aiEnabled && (
        <div className="space-y-4">
          <Card className="p-5">
            {d.containsCui ? <p className="text-muted-foreground"><Lock size={14} className="mr-1 inline" />This deal is marked as containing CUI, so AI tools are off for it.</p>
              : editor ? <AiPanel id={d.id} title={d.title} cachedBrief={brief} workspaces={workspaces} /> : <p className="text-muted-foreground">AI tools are available to users.</p>}
          </Card>
          <Card>
            <CardHeader title="Most similar past deals" description="Decided deals whose details read most like this one, with how they turned out." />
            {similar.length ? (
              <ul className="px-5 pb-4 text-sm">
                {similar.map((x) => (
                  <li key={x.id} className="flex items-center justify-between border-t border-border py-2">
                    <Link href={`/opportunities/${x.id}`} className="hover:underline">{x.title}</Link>
                    <span className="flex items-center gap-2"><StageBadge stage={x.stage} /><span className="tabular text-xs text-muted-foreground">{Math.round(x.score * 100)}% alike</span></span>
                  </li>
                ))}
              </ul>
            ) : <p className="px-5 pb-4 text-sm text-muted-foreground">Not available yet. It appears once deals are indexed with a Workspaces embeddings key (Profile → AI).</p>}
          </Card>
        </div>
      )}

      {tab === "history" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader title="Stage history" />
            <ol className="px-5 pb-4">
              {d.stageChanges.map((c) => (
                <li key={c.id} className="flex items-center gap-2 border-b border-border py-2 last:border-0">
                  <span className="w-36 text-xs text-muted-foreground">{dateTime(c.changedAt)}</span>
                  <span>{c.fromStage ? `${stageLabel(c.fromKey, c.fromStage)} → ` : ""}<span className="font-medium">{stageLabel(c.toKey, c.toStage)}</span></span>
                  <span className="ml-auto text-xs text-muted-foreground">{c.changedBy?.name ?? (c.changedById ? "" : "sync")}</span>
                </li>
              ))}
            </ol>
          </Card>
          <Card>
            <CardHeader title="Activity" description="Who changed what. Sensitive field contents are not shown." />
            <ol className="px-5 pb-4">
              {audits.map((a) => (
                <li key={a.id} className="border-b border-border py-2 last:border-0">
                  <div className="text-xs text-muted-foreground">{dateTime(a.createdAt)} · {a.actor?.name ?? a.actor?.email ?? "system"}</div>
                  <div>{a.summary}</div>
                </li>
              ))}
              {!audits.length && <li className="py-2 text-muted-foreground">No activity yet.</li>}
            </ol>
          </Card>
        </div>
      )}
    </>
  );
}
