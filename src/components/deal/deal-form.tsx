"use client";

import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import type { ActionState } from "@/app/actions/opportunity";
import { checkDuplicate } from "@/app/actions/opportunity";
import { Button, Field, inputCls } from "@/components/ui";
import { SOLICITATION_PHASES } from "@/lib/stages";
import { cn } from "@/lib/utils";

export type DealFormValues = Partial<Record<
  "ideasId" | "title" | "tsrNumber" | "description" | "agency" | "contractingOffice" | "estimatedValue" | "dueDate" | "closeDate" |
  "psmEmail" | "priority" | "probability" | "incumbent" | "contractVehicle" | "setAside" | "competitors" | "bidStrategy" | "internalNotes" |
  "crmOpportunityId" | "engagementScriptId" | "solicitationPhase" | "rfpReleaseDate" | "issuedDate" | "internalDueDate" | "legalReviewDate" |
  "userAgency" | "account" | "locationBase" | "locationCity" | "locationState" | "taskAcceptedBy",
  string
>> & Partial<Record<"lpta" | "eInvoicing" | "containsCui" | "locationNeedsReview" | "taskAccepted", boolean>>;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="grid gap-4 md:grid-cols-3">
      <legend className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{title}</legend>
      {children}
    </fieldset>
  );
}

function Check({ name, label, hint, defaultChecked, disabled }: { name: string; label: string; hint?: string; defaultChecked?: boolean; disabled?: boolean }) {
  return (
    <label className="flex items-start gap-2 pt-6 text-sm">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} disabled={disabled} className="mt-0.5 size-4 accent-primary" />
      <span>{label}{hint && <span className="block text-xs text-muted-foreground">{hint}</span>}</span>
    </label>
  );
}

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
  const [dup, setDup] = useState<{ kind: "duplicate" | "amendment" | "known-amendment"; id: string; title: string } | null>(null);

  // Duplicate check as you type: the old app only caught duplicates on save.
  useEffect(() => {
    const skip = !isNew || ideasId.trim().length < 3;
    const t = setTimeout(() => (skip ? setDup(null) : checkDuplicate(ideasId).then(setDup).catch(() => setDup(null))), skip ? 0 : 300);
    return () => clearTimeout(t);
  }, [ideasId, isNew]);

  type TextKey = Exclude<keyof DealFormValues, "lpta" | "eInvoicing" | "containsCui" | "locationNeedsReview" | "taskAccepted">;
  const f = (name: TextKey, props: Record<string, unknown> = {}) => ({
    name, defaultValue: values[name] ?? "", className: inputCls, disabled: readOnly, ...props,
  });
  const blocked = dup?.kind === "duplicate" || dup?.kind === "known-amendment";

  return (
    <form action={formAction} className="space-y-6">
      <div className="space-y-6" aria-disabled={readOnly}>
        <Section title="Solicitation">
          <Field label="IDEAS ID *" hint={dup ? undefined : "e.g. HC101326RA207, or HC101326RA207-0001 for an amendment"}>
            <input name="ideasId" value={ideasId} onChange={(e) => setIdeasId(e.target.value)} className={inputCls} required maxLength={40} disabled={readOnly} aria-describedby="dup-msg" />
            {dup && (
              <span id="dup-msg" role="status" className={`mt-1 block text-xs ${blocked ? "text-red-600" : "text-amber-700 dark:text-amber-400"}`}>
                {dup.kind === "duplicate" && <>Already tracked: </>}
                {dup.kind === "known-amendment" && <>This amendment is already recorded on </>}
                {dup.kind === "amendment" && <>This is an amendment. Saving adds it to </>}
                <Link className="underline" href={`/opportunities/${dup.id}`}>{dup.title}</Link>
              </span>
            )}
          </Field>
          <Field label="Title *" className="md:col-span-2"><input {...f("title")} required maxLength={300} /></Field>
          <Field label="TSR #"><input {...f("tsrNumber")} maxLength={60} /></Field>
          <Field label="Solicitation phase" hint="The government's phase, not ours">
            <select {...f("solicitationPhase")}>
              <option value="">Not set</option>
              {SOLICITATION_PHASES.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
          </Field>
          <Field label="Contracting office"><input {...f("contractingOffice")} maxLength={200} /></Field>
          <Field label="Opportunity ID (Salesforce / Dynamics)" hint="With the script ID, marks the deal official for the Tue/Thu calls"><input {...f("crmOpportunityId")} maxLength={60} /></Field>
          <Field label="Engagement script ID"><input {...f("engagementScriptId")} maxLength={60} /></Field>
          <Check name="taskAccepted" label="Task accepted in IDEAS" hint="Contracts accepted it in the portal" defaultChecked={values.taskAccepted} disabled={readOnly} />
          <Field label="Accepted by"><input {...f("taskAcceptedBy")} maxLength={120} placeholder="e.g. Grace" /></Field>
        </Section>

        <Section title="Customer">
          <Field label="Procuring agency">
            <input {...f("agency")} list="agency-list" maxLength={120} />
            <datalist id="agency-list">{agencies.map((a) => <option key={a} value={a} />)}</datalist>
          </Field>
          <Field label="User agency" hint="Who uses the service, if different"><input {...f("userAgency")} list="agency-list" maxLength={120} /></Field>
          <Field label="Account"><input {...f("account")} maxLength={120} /></Field>
          <Field label="Base / installation / site"><input {...f("locationBase")} maxLength={200} /></Field>
          <Field label="City"><input {...f("locationCity")} maxLength={120} /></Field>
          <Field label="State"><input {...f("locationState")} maxLength={60} /></Field>
          <Check name="locationNeedsReview" label="Location needs review" hint="Filled in by AI or unclear" defaultChecked={values.locationNeedsReview} disabled={readOnly} />
        </Section>

        <Section title="Dates">
          <Field label="RFP release"><input {...f("rfpReleaseDate")} type="date" /></Field>
          <Field label="Date issued"><input {...f("issuedDate")} type="date" /></Field>
          <Field label="Proposal due" hint="Response due in IDEAS"><input {...f("dueDate")} type="date" /></Field>
          <Field label="Internal due (submittal)"><input {...f("internalDueDate")} type="date" /></Field>
          <Field label="Legal review"><input {...f("legalReviewDate")} type="date" /></Field>
          <Field label="Expected award (close)"><input {...f("closeDate")} type="date" /></Field>
        </Section>

        <Section title="Deal">
          <Field label="Estimated value (USD)" hint="Leave blank if unknown. Blank is not $0."><input {...f("estimatedValue")} inputMode="decimal" placeholder="e.g. 250000 or 250k" /></Field>
          <Field label="Priority">
            <select {...f("priority")}>
              <option value="">Not set</option><option value="HIGH">High</option><option value="MEDIUM">Medium</option><option value="LOW">Low</option>
            </select>
          </Field>
          <Field label="Win probability %"><input {...f("probability")} type="number" min={0} max={100} /></Field>
          <Field label="Contract vehicle"><input {...f("contractVehicle")} maxLength={120} placeholder="EIS" /></Field>
          <Field label="Set-aside"><input {...f("setAside")} maxLength={120} /></Field>
          <Field label="Incumbent"><input {...f("incumbent")} maxLength={200} /></Field>
          <Check name="lpta" label="LPTA" hint="Lowest price technically acceptable" defaultChecked={values.lpta} disabled={readOnly} />
          <Check name="eInvoicing" label="G-Invoicing / e-invoicing required" defaultChecked={values.eInvoicing} disabled={readOnly} />
          <Field label="PSM email"><input {...f("psmEmail")} type="email" maxLength={200} /></Field>
        </Section>

        <Section title="Notes">
          <Field label="Description / scope" className="md:col-span-3"><textarea {...f("description")} rows={4} className={cn(inputCls, "h-auto py-2")} /></Field>
          <Field label="Competitors" className="md:col-span-3"><textarea {...f("competitors")} rows={2} className={cn(inputCls, "h-auto py-2")} /></Field>
          <Field label="Bid strategy" className="md:col-span-3"><textarea {...f("bidStrategy")} rows={3} className={cn(inputCls, "h-auto py-2")} /></Field>
          <Field label="Internal notes" className="md:col-span-3"><textarea {...f("internalNotes")} rows={3} className={cn(inputCls, "h-auto py-2")} /></Field>
          <div className="md:col-span-3">
            <Check name="containsCui" label="Contains CUI" hint="Turns off AI features, search indexing and Drive copies for this deal. Never paste CUI into Gemini." defaultChecked={values.containsCui} disabled={readOnly} />
          </div>
        </Section>
      </div>
      {!readOnly && (
        <div className="flex items-center gap-3">
          <Button variant="primary" disabled={pending || blocked}>{pending ? "Saving…" : submitLabel}</Button>
          {state?.error && <span className="text-red-600">{state.error}</span>}
          {state?.message && <span className="text-green-600">{state.message}</span>}
        </div>
      )}
    </form>
  );
}
