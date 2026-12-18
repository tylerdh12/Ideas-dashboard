"use client";

import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import type { ActionState } from "@/app/actions/opportunity";
import { checkDuplicate } from "@/app/actions/opportunity";
import { Button, Field, inputCls } from "@/components/ui";

export type DealFormValues = Partial<Record<
  "ideasId" | "title" | "tsrNumber" | "description" | "agency" | "contractingOffice" | "estimatedValue" | "dueDate" | "closeDate" |
  "psmEmail" | "priority" | "probability" | "incumbent" | "contractVehicle" | "setAside" | "competitors" | "bidStrategy" | "internalNotes",
  string
>>;

export function DealForm({ action, values = {}, agencies, submitLabel, readOnly, isNew }: {
  action: (s: ActionState, fd: FormData) => Promise<ActionState>;
  values?: DealFormValues;
  agencies: string[];
  submitLabel: string;
  readOnly?: boolean;
  isNew?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const [ideasId, setIdeasId] = useState(values.ideasId ?? "");
  const [dup, setDup] = useState<{ id: string; title: string } | null>(null);

  // Duplicate check as you type: the old app only caught duplicates on save.
  useEffect(() => {
    const skip = !isNew || ideasId.trim().length < 3;
    const t = setTimeout(() => (skip ? setDup(null) : checkDuplicate(ideasId).then(setDup).catch(() => setDup(null))), skip ? 0 : 300);
    return () => clearTimeout(t);
  }, [ideasId, isNew]);

  const f = (name: keyof DealFormValues, props: Record<string, unknown> = {}) => ({
    name, defaultValue: values[name] ?? "", className: inputCls, disabled: readOnly, ...props,
  });

  return (
    <form action={formAction} className="space-y-6">
      <fieldset className="grid gap-4 md:grid-cols-3" disabled={readOnly}>
        <Field label="IDEAS ID *" hint={dup ? undefined : "e.g. HC101326RA207"}>
          <input name="ideasId" value={ideasId} onChange={(e) => setIdeasId(e.target.value)} className={inputCls} required maxLength={40} />
          {dup && <span className="mt-1 block text-xs text-red-600">Already tracked: <Link className="underline" href={`/opportunities/${dup.id}`}>{dup.title}</Link></span>}
        </Field>
        <Field label="Title *" className="md:col-span-2"><input {...f("title")} required maxLength={300} /></Field>
        <Field label="Agency">
          <input {...f("agency")} list="agency-list" maxLength={120} />
          <datalist id="agency-list">{agencies.map((a) => <option key={a} value={a} />)}</datalist>
        </Field>
        <Field label="Contracting office"><input {...f("contractingOffice")} maxLength={200} /></Field>
        <Field label="TSR #"><input {...f("tsrNumber")} maxLength={60} /></Field>
        <Field label="Estimated value (USD)" hint="Leave blank if unknown. Blank is not $0."><input {...f("estimatedValue")} inputMode="decimal" placeholder="e.g. 250000 or 250k" /></Field>
        <Field label="Response due"><input {...f("dueDate")} type="date" /></Field>
        <Field label="Expected award"><input {...f("closeDate")} type="date" /></Field>
        <Field label="Priority">
          <select {...f("priority")}>
            <option value="">Not set</option><option value="HIGH">High</option><option value="MEDIUM">Medium</option><option value="LOW">Low</option>
          </select>
        </Field>
        <Field label="Win probability %"><input {...f("probability")} type="number" min={0} max={100} /></Field>
        <Field label="PSM email"><input {...f("psmEmail")} type="email" maxLength={200} /></Field>
        <Field label="Incumbent"><input {...f("incumbent")} maxLength={200} /></Field>
        <Field label="Contract vehicle"><input {...f("contractVehicle")} maxLength={120} placeholder="EIS" /></Field>
        <Field label="Set-aside"><input {...f("setAside")} maxLength={120} /></Field>
        <Field label="Description / scope" className="md:col-span-3"><textarea {...f("description")} rows={4} className={`${inputCls} h-auto py-2`} /></Field>
        <Field label="Competitors" className="md:col-span-3"><textarea {...f("competitors")} rows={2} className={`${inputCls} h-auto py-2`} /></Field>
        <Field label="Bid strategy" className="md:col-span-3"><textarea {...f("bidStrategy")} rows={3} className={`${inputCls} h-auto py-2`} /></Field>
        <Field label="Internal notes" className="md:col-span-3"><textarea {...f("internalNotes")} rows={3} className={`${inputCls} h-auto py-2`} /></Field>
      </fieldset>
      {!readOnly && (
        <div className="flex items-center gap-3">
          <Button variant="primary" disabled={pending || !!dup}>{pending ? "Saving…" : submitLabel}</Button>
          {state?.error && <span className="text-red-600">{state.error}</span>}
          {state?.message && <span className="text-green-600">{state.message}</span>}
        </div>
      )}
    </form>
  );
}
