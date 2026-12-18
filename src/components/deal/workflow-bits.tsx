"use client";

import { useActionState, useState, useTransition } from "react";
import Link from "next/link";
import { CheckCircle2, Circle, Link2, Mail, Trash2, Unlink } from "lucide-react";
import { addTask, applyAiDetails, clearReReview, deleteTask, linkOpportunity, setDocumentCui, setSalesAck, setTaskDone, unlinkOpportunity } from "@/app/actions/workflow";
import { draftHandoff } from "@/app/actions/integrations";
import type { ActionState } from "@/app/actions/opportunity";
import { Button, Field, inputCls } from "@/components/ui";
import { Confirm } from "@/components/confirm";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

function Msg({ s }: { s?: ActionState & { url?: string } }) {
  if (!s) return null;
  return (
    <span role="status" className={s.error ? "text-red-600" : "text-green-600"}>
      {s.error ?? s.message}
      {s.url && <a className="ml-2 underline" href={s.url} target="_blank" rel="noreferrer noopener">Open</a>}
    </span>
  );
}

const ACK = [
  { key: "NOT_SENT", label: "Not sent to sales yet" },
  { key: "PENDING", label: "Sent, waiting for an answer" },
  { key: "ACKNOWLEDGED", label: "Acknowledged" },
  { key: "DECLINED", label: "Declined" },
] as const;

export function SalesAckForm({ id, values, disabled }: { id: string; values: { status: string; by: string | null; reason: string | null }; disabled?: boolean }) {
  const [state, action, pending] = useActionState(setSalesAck.bind(null, id), undefined);
  const [status, setStatus] = useState(values.status);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-3">
      <fieldset disabled={disabled} className="contents">
        <Field label="Sales follow-up">
          <select name="status" value={status} onChange={(e) => setStatus(e.target.value)} className={inputCls}>
            {ACK.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
          </select>
        </Field>
        {status !== "NOT_SENT" && <Field label="Salesperson"><input name="by" defaultValue={values.by ?? ""} className={inputCls} maxLength={120} /></Field>}
        {status === "DECLINED" && <Field label="Why they declined *"><input name="reason" defaultValue={values.reason ?? ""} className={inputCls} maxLength={2000} required /></Field>}
      </fieldset>
      {!disabled && <div className="flex items-center gap-3 sm:col-span-3"><Button disabled={pending}>Save follow-up</Button><Msg s={state} /></div>}
    </form>
  );
}

export function HandoffButtons({ id, connected }: { id: string; connected: boolean }) {
  const [pending, start] = useTransition();
  const [s, setS] = useState<ActionState & { url?: string }>();
  const notify = (r: ActionState & { url?: string }) => {
    setS(r);
    if (r?.error) toast.error(r.error);
    else if (r?.message) toast.success(r.message, r.url ? { action: { label: "Open in Gmail", onClick: () => window.open(r.url, "_blank", "noopener,noreferrer") } } : undefined);
  };
  if (!connected) return <p className="text-xs text-muted-foreground">Connect Google Workspace in your profile to draft hand-off emails from here.</p>;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button disabled={pending} onClick={() => start(async () => notify(await draftHandoff(id, "sales")))}><Mail size={14} /> Draft email to Sales</Button>
      <Button disabled={pending} onClick={() => start(async () => notify(await draftHandoff(id, "contracts")))}><Mail size={14} /> Draft email to Contracts</Button>
      <span className="text-xs text-muted-foreground">Drafts land in your Gmail for you to check and send.</span>
      <Msg s={s} />
    </div>
  );
}

export function TaskForm({ id, members }: { id: string; members: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(addTask.bind(null, id), undefined);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr_auto] sm:items-end">
      <Field label="Task"><input name="title" required maxLength={200} className={inputCls} placeholder="e.g. Pricing, technical volume, legal review" /></Field>
      <Field label="Owner">
        <select name="ownerId" className={inputCls} defaultValue="">
          <option value="">Unassigned</option>
          {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </Field>
      <Field label="Due"><input name="dueDate" type="date" className={inputCls} /></Field>
      <Button variant="primary" disabled={pending}>Add task</Button>
      <div className="sm:col-span-4"><Msg s={state} /></div>
    </form>
  );
}

export function TaskRow({ task, editable, deal }: { task: { id: string; title: string; status: string; dueDate: string | null; owner: string | null; late: boolean }; editable: boolean; deal?: { id: string; label: string } }) {
  const [pending, start] = useTransition();
  const done = task.status === "DONE";
  return (
    <li className="flex items-center gap-3 border-t border-border px-5 py-2.5">
      <button type="button" disabled={!editable || pending} onClick={() => start(() => setTaskDone(task.id, !done))}
        aria-label={done ? `Reopen ${task.title}` : `Mark ${task.title} done`} className="text-muted-foreground hover:text-foreground disabled:opacity-50">
        {done ? <CheckCircle2 size={18} className="text-green-600" /> : <Circle size={18} />}
      </button>
      <span className="min-w-0 flex-1">
        <span className={done ? "text-muted-foreground line-through" : ""}>{task.title}</span>
        {deal && <Link href={`/opportunities/${deal.id}?tab=tasks`} className="block truncate text-xs text-muted-foreground hover:underline">{deal.label}</Link>}
      </span>
      <span className="text-xs text-muted-foreground">{task.owner ?? "Unassigned"}</span>
      <span className={`w-24 text-right text-xs tabular ${task.late && !done ? "font-medium text-red-600" : "text-muted-foreground"}`}>{task.dueDate ?? "No date"}</span>
      {editable && (
        <Confirm title="Delete this task?" description={task.title} onConfirm={() => start(() => deleteTask(task.id))}>
          <button type="button" disabled={pending} aria-label={`Delete ${task.title}`} className="rounded text-muted-foreground hover:text-red-600 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none">
            <Trash2 size={14} />
          </button>
        </Confirm>
      )}
    </li>
  );
}

export function LinkForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState(linkOpportunity.bind(null, id), undefined);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-[1fr_160px_auto_auto] sm:items-end">
      <Field label="Other IDEAS number or TSR"><input name="other" required maxLength={40} className={inputCls} /></Field>
      <Field label="Kind">
        <select name="kind" className={inputCls} defaultValue="PAIRED"><option value="PAIRED">Paired (awarded together)</option><option value="RELATED">Related</option></select>
      </Field>
      <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" name="mustWinTogether" className="size-4" /> Must win together</label>
      <Button disabled={pending}><Link2 size={14} /> Link</Button>
      <input type="hidden" name="note" value="" />
      <div className="sm:col-span-4"><Msg s={state} /></div>
    </form>
  );
}

export function LinkRow({ link, editable }: { link: { id: string; otherId: string; ideasId: string; title: string; kind: string; mustWinTogether: boolean }; editable: boolean }) {
  const [pending, start] = useTransition();
  return (
    <li className="flex items-center gap-3 border-t border-border px-5 py-2.5 text-sm">
      <span className="rounded border border-border px-1.5 text-xs">{link.kind === "PAIRED" ? "Paired" : "Related"}</span>
      <Link href={`/opportunities/${link.otherId}`} className="flex-1 hover:underline"><span className="font-mono text-xs">{link.ideasId}</span> {link.title}</Link>
      {link.mustWinTogether && <span className="text-xs font-medium text-amber-700 dark:text-amber-400">Must win together</span>}
      {editable && <button type="button" disabled={pending} onClick={() => start(() => unlinkOpportunity(link.id))} aria-label="Remove link" className="text-muted-foreground hover:text-red-600"><Unlink size={14} /></button>}
    </li>
  );
}

export function ReReviewButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return <Button className="h-7 text-xs" disabled={pending} onClick={() => start(() => clearReReview(id))}>Looked at it: keep no-bid</Button>;
}

export function DocCuiToggle({ docId, cui }: { docId: string; cui: boolean }) {
  const [pending, start] = useTransition();
  return (
    <label className="inline-flex items-center gap-1 text-xs" title="CUI is never copied to Drive or sent to AI">
      <input type="checkbox" checked={cui} disabled={pending} onChange={(e) => start(() => setDocumentCui(docId, e.target.checked))} className="size-3.5" /> CUI
    </label>
  );
}

type Details = {
  userAgency: string | null; userAgencyReason: string;
  locations: { base: string | null; city: string | null; state: string | null; clear: boolean }[];
  suggestedOwner: string | null; ownerReason: string; lpta: boolean | null; eInvoicing: boolean | null; setAside: string | null;
};

/** Shows what the AI found and lets a person apply it. Locations are always saved as "needs review". */
export function AiDetailsResult({ id, r }: { id: string; r: Details }) {
  const [loc, setLoc] = useState(0);
  const [useOwner, setUseOwner] = useState(Boolean(r.suggestedOwner));
  const [useAgency, setUseAgency] = useState(Boolean(r.userAgency));
  const [pending, start] = useTransition();
  const [s, setS] = useState<ActionState>();
  const l = r.locations[loc];
  return (
    <div className="space-y-3 text-sm">
      <dl className="grid gap-2 sm:grid-cols-[160px_1fr]">
        <dt className="text-muted-foreground">User agency</dt>
        <dd><label className="inline-flex items-center gap-2"><input type="checkbox" checked={useAgency} disabled={!r.userAgency} onChange={(e) => setUseAgency(e.target.checked)} />{r.userAgency ?? "Unclear"}</label><span className="block text-xs text-muted-foreground">{r.userAgencyReason}</span></dd>
        <dt className="text-muted-foreground">Locations</dt>
        <dd>
          {r.locations.length ? (
            <select className={cn(inputCls, "w-auto")} value={loc} onChange={(e) => setLoc(Number(e.target.value))}>
              {r.locations.map((x, i) => <option key={i} value={i}>{[x.base, x.city, x.state].filter(Boolean).join(", ") || "Unnamed"}{x.clear ? "" : " (unclear)"}</option>)}
            </select>
          ) : "None found"}
        </dd>
        <dt className="text-muted-foreground">Suggested owner</dt>
        <dd><label className="inline-flex items-center gap-2"><input type="checkbox" checked={useOwner} disabled={!r.suggestedOwner} onChange={(e) => setUseOwner(e.target.checked)} />{r.suggestedOwner ?? "No suggestion"}</label><span className="block text-xs text-muted-foreground">{r.ownerReason}</span></dd>
        <dt className="text-muted-foreground">Flags</dt>
        <dd>LPTA: {r.lpta == null ? "not stated" : r.lpta ? "yes" : "no"} · E-invoicing: {r.eInvoicing == null ? "not stated" : r.eInvoicing ? "yes" : "no"} · Set-aside: {r.setAside ?? "not stated"}</dd>
      </dl>
      <div className="flex items-center gap-3">
        <Button variant="primary" disabled={pending} onClick={() => start(async () => setS(await applyAiDetails(id, {
          userAgency: useAgency ? r.userAgency : null, location: l ?? null, ownerName: useOwner ? r.suggestedOwner : null, lpta: r.lpta, eInvoicing: r.eInvoicing, setAside: r.setAside,
        })))}>Apply to deal</Button>
        <span className="text-xs text-muted-foreground">Check it first: AI can be wrong. Locations are saved marked “needs review”.</span>
        <Msg s={s} />
      </div>
    </div>
  );
}
