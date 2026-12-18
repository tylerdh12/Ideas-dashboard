"use client";

import { useActionState, useState, useTransition } from "react";
import { saveEmailTemplate, updateAlertRules, decideOutcomeSuggestion, setSuggestionResult } from "@/app/actions/admin-settings";
import type { ActionState } from "@/app/actions/opportunity";
import { Button, Field, inputCls } from "@/components/ui";
import { cn } from "@/lib/utils";

function Msg({ s }: { s?: ActionState }) {
  if (!s) return null;
  return <span role={s.error ? "alert" : "status"} className={s.error ? "text-sm text-red-600" : "text-sm text-green-600"}>{s.error ?? s.message}</span>;
}

type Rules = { stageIdleDays: Record<string, number>; ackReminderDays: number; undecidedPastDueDays: number; submittedFollowUpDays: number; internalDateWarnDays: number };

export function AlertRulesForm({ rules, stages }: { rules: Rules; stages: { key: string; label: string }[] }) {
  const [state, action, pending] = useActionState(updateAlertRules, undefined);
  const num = (name: string, v: number, max = 365) => <input name={name} type="number" min={1} max={max} defaultValue={v} required className={cn(inputCls, "w-24")} />;
  return (
    <form action={action} className="space-y-4 px-5 pb-5">
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Flag a deal as stale when it sits in a stage for more than (days)</legend>
        <div className="flex flex-wrap gap-4">
          {stages.map((s) => <Field key={s.key} label={s.label}>{num(`idle_${s.key}`, rules.stageIdleDays[s.key] ?? 14)}</Field>)}
        </div>
      </fieldset>
      <div className="flex flex-wrap gap-4">
        <Field label="Remind about sales acknowledgment after (days)" hint="Sent to sales with no answer">{num("ackReminderDays", rules.ackReminderDays, 60)}</Field>
        <Field label="Warn before internal / legal dates (days)">{num("internalDateWarnDays", rules.internalDateWarnDays, 30)}</Field>
        <Field label="Ask for a result after submission (days)">{num("submittedFollowUpDays", rules.submittedFollowUpDays)}</Field>
        <Field label="Suggest archiving undecided deals past due by (days)">{num("undecidedPastDueDays", rules.undecidedPastDueDays)}</Field>
      </div>
      <div className="flex items-center gap-3"><Button variant="primary" disabled={pending}>Save alert rules</Button><Msg s={state} /></div>
    </form>
  );
}

export function TemplateForm({ t, vars }: { t: { key: string; name: string; to: string; cc: string; subject: string; body: string }; vars: readonly string[] }) {
  const [state, action, pending] = useActionState(saveEmailTemplate, undefined);
  return (
    <form action={action} className="space-y-3 px-5 pb-5">
      <input type="hidden" name="key" value={t.key} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Name"><input name="name" defaultValue={t.name} className={inputCls} required maxLength={80} /></Field>
        <Field label="To" hint="Comma-separated. Leave empty to pick when you send."><input name="to" defaultValue={t.to} className={inputCls} maxLength={1000} /></Field>
        <Field label="Cc"><input name="cc" defaultValue={t.cc} className={inputCls} maxLength={1000} /></Field>
      </div>
      <Field label="Subject"><input name="subject" defaultValue={t.subject} className={inputCls} required maxLength={300} /></Field>
      <Field label="Body" hint={`Placeholders: ${vars.map((v) => `{{${v}}}`).join(" ")}`}>
        <textarea name="body" defaultValue={t.body} rows={12} className={cn(inputCls, "h-auto font-mono text-xs")} required maxLength={10_000} />
      </Field>
      <div className="flex items-center gap-3"><Button variant="primary" disabled={pending}>Save template</Button><Msg s={state} /></div>
    </form>
  );
}

export function OutcomeDecision({ id, result, dealId, candidates }: { id: string; result: string; dealId: string | null; candidates: { id: string; label: string }[] }) {
  const [pending, start] = useTransition();
  const [deal, setDeal] = useState(dealId ?? "");
  const [err, setErr] = useState<string>();
  const run = (fn: () => Promise<unknown>) => start(async () => { setErr(undefined); try { await fn(); } catch (e) { setErr(e instanceof Error ? e.message : "That didn't work"); } });
  return (
    <div className="flex flex-wrap items-center gap-2">
      {result === "AWARD_UNKNOWN" && (
        <>
          <span className="text-xs text-muted-foreground">Award notice. Did we win?</span>
          <Button disabled={pending} onClick={() => run(() => setSuggestionResult(id, "WON"))}>Won</Button>
          <Button disabled={pending} onClick={() => run(() => setSuggestionResult(id, "LOST"))}>Lost</Button>
        </>
      )}
      {!dealId && (
        <select aria-label="Deal this notice is about" value={deal} onChange={(e) => setDeal(e.target.value)} className={cn(inputCls, "max-w-xs")}>
          <option value="">Pick the deal…</option>
          {candidates.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      )}
      <Button variant="primary" disabled={pending || result === "AWARD_UNKNOWN" || !deal} onClick={() => run(() => decideOutcomeSuggestion(id, true, deal || undefined))}>Apply</Button>
      <Button disabled={pending} onClick={() => run(() => decideOutcomeSuggestion(id, false))}>Dismiss</Button>
      {err && <span role="alert" className="text-sm text-red-600">{err}</span>}
    </div>
  );
}
