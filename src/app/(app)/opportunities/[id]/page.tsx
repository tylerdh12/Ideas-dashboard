import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink, FileText, ShieldCheck } from "lucide-react";
import { Badge, Card, CardHeader, Empty, StageBadge } from "@/components/ui";
import { DealForm } from "@/components/deal/deal-form";
import { AiPanel } from "@/components/deal/ai-panel";
import {
  DocActions, GeminiNotes, NoteForm, OutcomeForm, OwnersEditor, ReviewScheduler, Scorecard, StageSelect, UploadForm, WorkspaceButtons,
} from "@/components/deal/client-bits";
import { updateOpportunity } from "@/app/actions/opportunity";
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
    },
  });
  if (!d) notFound();
  const editor = can(user.role, "EDITOR");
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
  let brief = null;
  try { brief = d.aiBrief ? JSON.parse(d.aiBrief) : null; } catch { brief = null; }

  return (
    <>
      <Link href="/opportunities" className="mb-3 inline-flex items-center gap-1 text-fg-muted hover:text-fg"><ArrowLeft size={14} /> Opportunities</Link>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
            <span className="font-mono">{d.ideasId}</span>
            {d.tsrNumber && <span>TSR {d.tsrNumber}</span>}
            <Badge>{d.source.toLowerCase()}</Badge>
            {d.triagedAt === null && <Badge className="border-sky-300 text-sky-700 dark:text-sky-300">In intake queue</Badge>}
            {d.sourceUrl && /^https:\/\//.test(d.sourceUrl) && (
              <a href={d.sourceUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 underline">IDEAS notice <ExternalLink size={11} /></a>
            )}
          </div>
          <h1 className="mt-1 text-xl font-semibold tracking-tight">{d.title}</h1>
          <p className="mt-0.5 text-fg-muted">{d.agency?.name ?? "No agency"}{d.contractingOffice ? ` · ${d.contractingOffice}` : ""}</p>
        </div>
        <div className="flex items-center gap-2">
          {editor ? <StageSelect id={d.id} stage={d.stage} /> : <StageBadge stage={d.stage} />}
        </div>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Card className="p-3"><div className="text-xs text-fg-muted">Est. value</div><div className="mt-1 font-semibold tabular">{money(value)}</div></Card>
        <Card className="p-3"><div className="text-xs text-fg-muted">Response due</div><div className="mt-1 font-semibold">{date(d.dueDate)}</div>
          {d.dueDate && <div className={cn("text-xs", due.tone === "danger" ? "text-red-600" : due.tone === "warn" ? "text-amber-600" : "text-fg-muted")}>{due.text}</div>}</Card>
        <Card className="p-3"><div className="text-xs text-fg-muted">Decision</div><div className="mt-1 font-semibold">{d.decision === "UNDECIDED" ? "Undecided" : d.decision === "PURSUE" ? "Pursue" : "No bid"}</div></Card>
        <Card className="p-3"><div className="text-xs text-fg-muted">Go/no-go score</div><div className="mt-1 font-semibold">{scoreTotal == null ? "Not scored" : `${scoreTotal} / 25`}</div></Card>
        <Card className="p-3"><div className="text-xs text-fg-muted">Risk</div><div className={cn("mt-1 font-semibold", risk.level === "High" ? "text-red-600" : risk.level === "Medium" ? "text-amber-600" : "text-green-600")}>{risk.level}</div>
          <div className="truncate text-xs text-fg-muted" title={risk.reasons.map((r) => r.label).join(", ")}>{risk.reasons[0]?.label ?? "Nothing flagged"}</div></Card>
      </div>

      <Card className="mb-4 p-4">
        <div className="mb-2 text-xs font-medium text-fg-muted">Owners</div>
        <OwnersEditor id={d.id} members={members} current={d.owners.map((o) => ({ id: o.teamMemberId, isLead: o.isLead }))} disabled={!editor} />
        {d.ownerRaw && <p className="mt-2 text-xs text-fg-muted">Tracker said: “{d.ownerRaw}”</p>}
        <div className="mt-3 border-t border-border pt-3">
          <WorkspaceButtons id={d.id} hasDue={!!d.dueDate} folderUrl={d.driveFolderUrl} connected={workspaces} />
        </div>
      </Card>

      <nav className="mb-4 flex gap-1 overflow-x-auto border-b border-border">
        {TABS.filter((t) => t.key !== "ai" || aiEnabled).map((t) => (
          <Link key={t.key} href={`?tab=${t.key}`} scroll={false}
            className={cn("-mb-px border-b-2 px-3 py-2 whitespace-nowrap", tab === t.key ? "border-accent font-medium" : "border-transparent text-fg-muted hover:text-fg")}>
            {t.label}{t.key === "documents" && d.documents.length ? ` (${d.documents.length})` : ""}{t.key === "notes" && d.notes.length ? ` (${d.notes.length})` : ""}
          </Link>
        ))}
      </nav>

      {tab === "details" && (
        <Card className="p-5">
          {d.lockedFields.length > 0 && <p className="mb-4 text-xs text-fg-muted">Edited here, so tracker syncs won’t overwrite: {d.lockedFields.join(", ")}</p>}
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
              }} />
              {d.decisionAt && <p className="mt-3 text-xs text-fg-muted">Decision recorded {dateTime(d.decisionAt)}</p>}
            </div>
          </Card>
          {editor && workspaces && (
            <Card className="p-5"><ReviewScheduler id={d.id} /></Card>
          )}
          {(["SUBMITTED", "WON", "LOST"] as string[]).includes(d.stage) && (
            <Card>
              <CardHeader title="Award outcome" description="Recording why we won or lost is what makes the win/loss report useful." />
              <div className="px-5 pb-5">
                {editor ? <OutcomeForm id={d.id} values={{ outcomeReason: d.outcomeReason, awardedTo: d.awardedTo, awardValue: toNum(d.awardValue), stage: d.stage }} />
                  : <p>{d.outcomeReason ?? "No outcome recorded yet."}</p>}
              </div>
            </Card>
          )}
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
                    <td className="px-3 py-2 text-xs text-fg-muted whitespace-nowrap">{Math.ceil(doc.sizeBytes / 1024).toLocaleString()} KB</td>
                    <td className="px-3 py-2 text-xs whitespace-nowrap">
                      {doc.scanStatus === "CLEAN" ? <span className="inline-flex items-center gap-1 text-green-600"><ShieldCheck size={12} /> scanned</span> : <span className="text-fg-muted">{doc.scanStatus.toLowerCase()}</span>}
                    </td>
                    <td className="px-3 py-2 text-xs text-fg-muted whitespace-nowrap">{dateTime(doc.createdAt)}</td>
                    <td className="px-5 py-2">{editor && <DocActions docId={doc.id} canCopy={workspaces} driveUrl={doc.driveUrl} driveError={doc.driveError} />}</td>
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
                <div className="mb-1 text-xs text-fg-muted">{n.author?.name ?? n.author?.email ?? "Someone"} · {dateTime(n.createdAt)}</div>
                <p className="whitespace-pre-wrap">{n.body}</p>
              </div>
            )) : <Empty title="No notes yet" />}
          </Card>
        </div>
      )}

      {tab === "ai" && aiEnabled && (
        <div className="space-y-4">
          <Card className="p-5">
            {editor ? <AiPanel id={d.id} title={d.title} cachedBrief={brief} workspaces={workspaces} /> : <p className="text-fg-muted">AI tools are available to users.</p>}
          </Card>
          <Card>
            <CardHeader title="Most similar past deals" description="Decided deals whose details read most like this one, with how they turned out." />
            {similar.length ? (
              <ul className="px-5 pb-4 text-sm">
                {similar.map((x) => (
                  <li key={x.id} className="flex items-center justify-between border-t border-border py-2">
                    <Link href={`/opportunities/${x.id}`} className="hover:underline">{x.title}</Link>
                    <span className="flex items-center gap-2"><StageBadge stage={x.stage} /><span className="tabular text-xs text-fg-muted">{Math.round(x.score * 100)}% alike</span></span>
                  </li>
                ))}
              </ul>
            ) : <p className="px-5 pb-4 text-sm text-fg-muted">Not available yet. It appears once deals are indexed with a Workspaces embeddings key (Profile → AI).</p>}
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
                  <span className="w-36 text-xs text-fg-muted">{dateTime(c.changedAt)}</span>
                  <span>{c.fromStage ? `${STAGE_META[c.fromStage].label} → ` : ""}<span className="font-medium">{STAGE_META[c.toStage].label}</span></span>
                  <span className="ml-auto text-xs text-fg-muted">{c.changedBy?.name ?? (c.changedById ? "" : "sync")}</span>
                </li>
              ))}
            </ol>
          </Card>
          <Card>
            <CardHeader title="Activity" description="Who changed what. Sensitive field contents are not shown." />
            <ol className="px-5 pb-4">
              {audits.map((a) => (
                <li key={a.id} className="border-b border-border py-2 last:border-0">
                  <div className="text-xs text-fg-muted">{dateTime(a.createdAt)} · {a.actor?.name ?? a.actor?.email ?? "system"}</div>
                  <div>{a.summary}</div>
                </li>
              ))}
              {!audits.length && <li className="py-2 text-fg-muted">No activity yet.</li>}
            </ol>
          </Card>
        </div>
      )}
    </>
  );
}
