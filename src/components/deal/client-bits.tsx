"use client";

import { useActionState, useState, useTransition } from "react";
import { CalendarPlus, ExternalLink, FolderOpen, Loader2, Trash2, UploadCloud, Video } from "lucide-react";
import type { Stage } from "@/generated/prisma/enums";
import type { PipelineStage } from "@/lib/stages";
import { DEFAULT_NO_BID_OPTIONS, type NoBidOption } from "@/lib/no-bid";
import { addNote, deleteDocument, moveStage, recordOutcome, saveScorecard, setOwners, uploadDocuments, type ActionState } from "@/app/actions/opportunity";
import { addDeadlineToCalendar, copyDocumentToDrive, findMeetingNotes, importMeetingNotes, openDriveFolder, scheduleReview } from "@/app/actions/integrations";
import { Button, Field, inputCls } from "@/components/ui";
import { Confirm } from "@/components/confirm";
import { cn } from "@/lib/utils";

function Msg({ s }: { s?: ActionState & { url?: string } }) {
  if (!s) return null;
  return (
    <span role={s.error ? "alert" : "status"} className={s.error ? "text-red-600" : "text-green-600"}>
      {s.error ?? s.message}
      {s.url && <a className="ml-2 underline" href={s.url} target="_blank" rel="noreferrer noopener">Open</a>}
    </span>
  );
}

export function StageSelect({ id, stage, stages, disabled }: { id: string; stage: string; stages: PipelineStage[]; disabled?: boolean }) {
  const [pending, start] = useTransition();
  return (
    <select
      className={cn(inputCls, "w-auto")}
      defaultValue={stage}
      disabled={disabled || pending}
      onChange={(e) => start(() => moveStage(id, e.target.value))}
      aria-label="Stage"
    >
      {stages.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
    </select>
  );
}

export function OwnersEditor({ id, members, current, disabled }: { id: string; members: { id: string; name: string }[]; current: { id: string; isLead: boolean }[]; disabled?: boolean }) {
  const [sel, setSel] = useState<string[]>(current.map((c) => c.id));
  const [lead, setLead] = useState<string | null>(current.find((c) => c.isLead)?.id ?? current[0]?.id ?? null);
  const [pending, start] = useTransition();
  const [saved, setSaved] = useState(false);
  const toggle = (m: string) => { setSaved(false); setSel((s) => (s.includes(m) ? s.filter((x) => x !== m) : [...s, m])); };
  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {members.map((m) => (
          <button key={m.id} type="button" disabled={disabled} onClick={() => toggle(m.id)}
            className={`rounded-full border px-2.5 py-1 text-xs ${sel.includes(m.id) ? "border-primary bg-primary/10 font-medium" : "border-border text-muted-foreground"}`}>
            {m.name}{lead === m.id && sel.includes(m.id) ? " ★" : ""}
          </button>
        ))}
      </div>
      {!disabled && (
        <div className="mt-2 flex items-center gap-2 text-xs">
          <span className="text-muted-foreground">Lead:</span>
          <select className={cn(inputCls, "h-7 w-auto text-xs")} value={lead ?? ""} onChange={(e) => { setLead(e.target.value || null); setSaved(false); }}>
            <option value="">First selected</option>
            {sel.map((s) => <option key={s} value={s}>{members.find((m) => m.id === s)?.name}</option>)}
          </select>
          <Button className="h-7" disabled={pending} onClick={() => start(async () => { await setOwners(id, sel, lead); setSaved(true); })}>
            {pending ? "Saving…" : "Save owners"}
          </Button>
          {saved && <span className="text-green-600">Saved</span>}
        </div>
      )}
    </div>
  );
}

const SCORES = [
  ["scoreCustomer", "Customer relationship"], ["scoreTechnical", "Technical fit"], ["scoreCompetitive", "Competitive position"],
  ["scorePrice", "Price position"], ["scoreCapacity", "Team capacity"],
] as const;

export function Scorecard({ id, values, disabled, noBidReasons = [], noBidOther, options = DEFAULT_NO_BID_OPTIONS }: { id: string; values: Record<string, number | string | null>; disabled?: boolean; noBidReasons?: string[]; noBidOther?: string | null; options?: NoBidOption[] }) {
  const [state, action, pending] = useActionState(saveScorecard.bind(null, id), undefined);
  const [decision, setDecision] = useState(String(values.decision ?? "UNDECIDED"));
  const [reasons, setReasons] = useState<string[]>(noBidReasons);
  return (
    <form action={action} className="space-y-4">
      <fieldset disabled={disabled} className="grid gap-3 sm:grid-cols-5">
        {SCORES.map(([k, label]) => (
          <Field key={k} label={label} hint="1 = poor, 5 = strong">
            <select name={k} defaultValue={values[k] ?? ""} className={inputCls}>
              <option value="">—</option>
              {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </Field>
        ))}
      </fieldset>
      <fieldset disabled={disabled} className="grid gap-3 sm:grid-cols-[200px_1fr]">
        <Field label="Decision">
          <select name="decision" value={decision} onChange={(e) => setDecision(e.target.value)} className={inputCls}>
            <option value="UNDECIDED">Undecided</option><option value="PURSUE">Pursue</option><option value="NO_BID">No bid</option>
          </select>
        </Field>
        <Field label="Why" hint={decision === "NO_BID" ? "Optional extra detail." : "Required to pursue. This is what win/loss reporting learns from."}>
          <textarea name="decisionRationale" defaultValue={String(values.decisionRationale ?? "")} rows={2} className={cn(inputCls, "h-auto py-2")} maxLength={5000} />
        </Field>
      </fieldset>
      {decision === "NO_BID" && (
        <fieldset disabled={disabled} className="space-y-2">
          <legend className="text-sm font-medium">No-bid reasons <span className="font-normal text-muted-foreground">(pick all that apply)</span></legend>
          <div className="flex flex-wrap gap-1.5">
            {options.filter((r) => r.active || noBidReasons.includes(r.key)).map((r) => {
              const on = reasons.includes(r.key);
              return (
                <label key={r.key} className={`cursor-pointer rounded-full border px-2.5 py-1 text-xs focus-within:ring-2 focus-within:ring-primary ${on ? "border-primary bg-primary/10 font-medium" : "border-border text-muted-foreground"}`}>
                  <input type="checkbox" name="noBidReasons" value={r.key} checked={on} className="sr-only"
                    onChange={() => setReasons((x) => (on ? x.filter((k) => k !== r.key) : [...x, r.key]))} />
                  {r.label}
                </label>
              );
            })}
          </div>
          {reasons.includes("OTHER") && <input name="noBidOther" defaultValue={noBidOther ?? ""} placeholder="What's the other reason?" className={inputCls} maxLength={1000} required />}
        </fieldset>
      )}
      {!disabled && <div className="flex items-center gap-3"><Button variant="primary" disabled={pending}>Save scorecard</Button><Msg s={state} /></div>}
    </form>
  );
}

export function OutcomeForm({ id, values }: { id: string; values: { outcomeReason: string | null; awardedTo: string | null; awardValue: number | null; stage: Stage; lessonsLearned?: string | null } }) {
  const [state, action, pending] = useActionState(recordOutcome.bind(null, id), undefined);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-4">
      <Field label="Result">
        <select name="result" defaultValue={values.stage === "LOST" ? "LOST" : "WON"} className={inputCls}>
          <option value="WON">Won</option><option value="LOST">Lost</option>
        </select>
      </Field>
      <Field label="Awarded to"><input name="awardedTo" defaultValue={values.awardedTo ?? ""} className={inputCls} maxLength={200} /></Field>
      <Field label="Award value"><input name="awardValue" defaultValue={values.awardValue ?? ""} className={inputCls} /></Field>
      <div />
      <Field label="Why we won or lost *" className="sm:col-span-4">
        <textarea name="outcomeReason" defaultValue={values.outcomeReason ?? ""} rows={3} className={cn(inputCls, "h-auto py-2")} required maxLength={5000}
          placeholder="e.g. Lost on price: incumbent bid 18% lower. Won: only bidder with on-net fiber at 3 of 4 sites." />
      </Field>
      <Field label="Lessons learned" className="sm:col-span-4" hint="What would we do differently next time?">
        <textarea name="lessonsLearned" defaultValue={values.lessonsLearned ?? ""} rows={2} className={cn(inputCls, "h-auto py-2")} maxLength={10000} />
      </Field>
      <div className="flex items-center gap-3 sm:col-span-4"><Button variant="primary" disabled={pending}>Record outcome</Button><Msg s={state} /></div>
    </form>
  );
}

export function NoteForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState(addNote.bind(null, id), undefined);
  return (
    <form action={action} className="space-y-2">
      <textarea name="body" rows={3} className={cn(inputCls, "h-auto py-2")} placeholder="Add a note for the team…" maxLength={10000} required />
      <div className="flex items-center gap-3"><Button disabled={pending}>Add note</Button><Msg s={state} /></div>
    </form>
  );
}

export function UploadForm({ id, maxMb }: { id: string; maxMb: number }) {
  const [state, action, pending] = useActionState(uploadDocuments.bind(null, id), undefined);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <input type="file" name="files" multiple accept=".pdf,.docx,.xlsx,.pptx,.doc,.xls,.zip,.txt,.csv,.png,.jpg,.jpeg" className="text-sm" />
      <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" name="cui" /> Contains CUI</label>
      <Button disabled={pending}>{pending ? <Loader2 size={14} className="animate-spin" /> : <UploadCloud size={14} />} Upload</Button>
      <span className="w-full text-xs text-muted-foreground">PDF, Office, ZIP, text or images, up to {maxMb} MB each. Every file is type-checked and virus-scanned. <b className="font-medium text-amber-700 dark:text-amber-400">If a file has CUI markings, tick Contains CUI.</b> CUI files are never copied to Google Drive or sent to AI.</span>
      <Msg s={state} />
    </form>
  );
}

export function DocActions({ docId, canCopy, driveUrl, driveError }: { docId: string; canCopy: boolean; driveUrl: string | null; driveError: string | null }) {
  const [pending, start] = useTransition();
  const [s, setS] = useState<ActionState>();
  return (
    <div className="flex items-center justify-end gap-2">
      {driveUrl ? (
        <a className="inline-flex items-center gap-1 text-xs underline" href={driveUrl} target="_blank" rel="noreferrer noopener">In Drive <ExternalLink size={11} /></a>
      ) : canCopy ? (
        <Button className="h-7 text-xs" disabled={pending} title={driveError ?? undefined} onClick={() => start(async () => setS(await copyDocumentToDrive(docId)))}>
          Copy to Drive
        </Button>
      ) : null}
      <Confirm title="Delete this document?" description="It is removed from the dashboard and its Drive copy is moved to trash." onConfirm={() => start(() => deleteDocument(docId))}>
        <Button className="h-7 text-xs" variant="ghost" aria-label="Delete document" disabled={pending}>
          <Trash2 size={13} />
        </Button>
      </Confirm>
      {s && <Msg s={s} />}
    </div>
  );
}

export function WorkspaceButtons({ id, hasDue, folderUrl, connected }: { id: string; hasDue: boolean; folderUrl: string | null; connected: boolean }) {
  const [pending, start] = useTransition();
  const [s, setS] = useState<ActionState & { url?: string }>();
  if (!connected) return <p className="text-xs text-muted-foreground">Connect Google Workspace in your profile to use Drive, Calendar, Meet and Gemini notes from here.</p>;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {folderUrl ? (
        <a href={folderUrl} target="_blank" rel="noreferrer noopener" className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-3 text-sm hover:bg-muted"><FolderOpen size={14} /> Drive folder</a>
      ) : (
        <Button disabled={pending} onClick={() => start(async () => { const r = await openDriveFolder(id); setS(r); if (r.url) window.open(r.url, "_blank", "noopener"); })}><FolderOpen size={14} /> Create Drive folder</Button>
      )}
      {hasDue && <Button disabled={pending} onClick={() => start(async () => setS(await addDeadlineToCalendar(id)))}><CalendarPlus size={14} /> Due date to my calendar</Button>}
      <Msg s={s} />
    </div>
  );
}

export function ReviewScheduler({ id }: { id: string }) {
  const [state, action, pending] = useActionState(scheduleReview.bind(null, id), undefined);
  const tz = (() => { const m = -new Date().getTimezoneOffset(); const s = m >= 0 ? "+" : "-"; const a = Math.abs(m); return `${s}${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`; })();
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="tz" value={tz} />
      <Field label="Bid/no-bid review"><input type="datetime-local" name="start" required className={cn(inputCls, "w-auto")} /></Field>
      <Field label="Length">
        <select name="minutes" defaultValue="30" className={cn(inputCls, "w-auto")}><option value="30">30 min</option><option value="45">45 min</option><option value="60">1 hour</option></select>
      </Field>
      <Button disabled={pending}><Video size={14} /> Schedule with owners</Button>
      <Msg s={state} />
    </form>
  );
}

export function GeminiNotes({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const [list, setList] = useState<{ id: string; name: string; modified?: string }[] | null>(null);
  const [s, setS] = useState<ActionState>();
  return (
    <div className="space-y-2">
      <Button disabled={pending} onClick={() => start(async () => { const r = await findMeetingNotes(id); if (r.ok) setList(r.notes); else setS({ error: r.error }); })}>
        Find Gemini meeting notes for this deal
      </Button>
      {list && !list.length && <p className="text-xs text-muted-foreground">No notes docs mention this solicitation number.</p>}
      {list?.map((n) => (
        <div key={n.id} className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm">
          <span>{n.name}{n.modified && <span className="ml-2 text-xs text-muted-foreground">{n.modified.slice(0, 10)}</span>}</span>
          <Button className="h-7 text-xs" disabled={pending} onClick={() => start(async () => setS(await importMeetingNotes(id, n.id, n.name)))}>Add to deal</Button>
        </div>
      ))}
      <Msg s={s} />
    </div>
  );
}
