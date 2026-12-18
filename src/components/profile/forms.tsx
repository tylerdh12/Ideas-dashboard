"use client";

import { useActionState, useState, useTransition } from "react";
import { Copy, Trash2 } from "lucide-react";
import type { ActionState } from "@/app/actions/opportunity";
import { createAccessToken, removeAiSettings, revokeAccessToken, saveAiSettings, testAiSettings } from "@/app/actions/profile";
import { linkTeamMember, removeWorkspacesToken, saveWorkspacesToken, setDigest, setNewNoticeEmail } from "@/app/actions/integrations";
import { Button, Field, inputCls } from "@/components/ui";
import { Confirm } from "@/components/confirm";
import { cn } from "@/lib/utils";

function Msg({ s }: { s?: ActionState }) {
  if (!s) return null;
  return <span role={s.error ? "alert" : "status"} className={s.error ? "text-sm text-red-600" : "text-sm text-green-600"}>{s.error ?? s.message}</span>;
}

type Provider = "WORKSPACES_LLM" | "OPENAI_COMPATIBLE" | "ANTHROPIC";
export type AiCurrent = { provider: Provider; baseUrl: string | null; model: string; fastModel: string | null; keyLast4: string | null; embedLast4: string | null; embedModel: string | null; verifiedAt: string | null } | null;
export type AiPolicy = { providers: string[]; textModels: string[]; embedModels: string[]; gateway: boolean };

export function AiSettingsForm({ current, policy }: { current: AiCurrent; policy: AiPolicy }) {
  const [state, action, pending] = useActionState(saveAiSettings, undefined);
  const [test, setTest] = useState<ActionState>();
  const [testing, startTest] = useTransition();
  const others = policy.providers.some((p) => p !== "workspaces");
  const [provider, setProvider] = useState<Provider>(current?.provider ?? (policy.gateway ? "WORKSPACES_LLM" : "OPENAI_COMPATIBLE"));
  const ws = provider === "WORKSPACES_LLM";
  return (
    <form action={action} className="space-y-4 px-5 pb-5">
      {ws && (
        <details className="rounded-md border border-border bg-muted/40 p-3 text-sm" open={!current}>
          <summary className="cursor-pointer font-medium">How to get your keys (2 minutes)</summary>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
            <li>Open N&amp;T Workspaces and go to <b>LLM Keys</b>.</li>
            <li>Under <b>Text Generation Key</b>, keep the gateway on <b>N&amp;T Workspaces (internal)</b>, pick an approved Gemini model (prefer one ending in <b>_standard-us</b> for federal data, such as gemini-3.5-flash_standard-us), and press <b>Provision Key</b>.</li>
            <li>Copy the key right away (it is shown only once) and paste it below. Choose the same model here.</li>
            <li>Under <b>Text Embedding Key</b>, pick <b>text-embedding-005</b>, press <b>Provision Key</b>, and paste that key below too. It powers “Search by meaning” and “similar past deals”.</li>
          </ol>
          <p className="mt-2 text-xs text-muted-foreground">Only Gemini models may be used with federal data. Claude, Gemma and other models are refused here.</p>
        </details>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        {others && (
          <Field label="Provider">
            <select name="provider" className={inputCls} value={provider} onChange={(e) => setProvider(e.target.value as Provider)}>
              {policy.gateway && <option value="WORKSPACES_LLM">N&amp;T Workspaces gateway (approved for federal data)</option>}
              {policy.providers.includes("openai-compatible") && <option value="OPENAI_COMPATIBLE">OpenAI-compatible endpoint</option>}
              {policy.providers.includes("anthropic") && <option value="ANTHROPIC">Anthropic</option>}
            </select>
          </Field>
        )}
        {!others && <input type="hidden" name="provider" value="WORKSPACES_LLM" />}
        {provider === "OPENAI_COMPATIBLE" && (
          <Field label="Endpoint URL" hint="Must be https. Private network addresses need an admin allowlist.">
            <input name="baseUrl" className={inputCls} defaultValue={current?.baseUrl ?? ""} placeholder="https://…/v1" />
          </Field>
        )}
        <Field label={ws ? "Model your text key is for" : "Model"} hint={ws ? "The gateway locks each key to one model; pick the one you provisioned." : "Must match the server's approved models."}>
          {ws ? (
            <select name="model" className={inputCls} defaultValue={current?.model ?? policy.textModels[0]} required>
              {policy.textModels.map((m) => <option key={m} value={m}>{m}{m.endsWith("_standard-us") ? " (recommended)" : ""}</option>)}
            </select>
          ) : <input name="model" className={inputCls} defaultValue={current?.model ?? ""} required />}
        </Field>
        {!ws && (
          <Field label="Fast model (optional)" hint="Used for quick summaries. Blank means the same model.">
            <input name="fastModel" className={inputCls} defaultValue={current?.fastModel ?? ""} />
          </Field>
        )}
        <Field label={ws ? "Text generation key" : "API key"} hint={current?.keyLast4 ? `Saved key ends in ${current.keyLast4}. Leave blank to keep it.` : "Stored encrypted. Only you can use it."} className="md:col-span-2">
          <input name="apiKey" type="password" autoComplete="off" className={inputCls} placeholder={current?.keyLast4 ? `••••${current.keyLast4}` : ""} />
        </Field>
        {policy.gateway && (
          <>
            <Field label="Embeddings key (optional)" hint={current?.embedLast4 ? `Saved key ends in ${current.embedLast4}. Leave blank to keep it.` : "Turns on Search by meaning and similar past deals."}>
              <input name="embedKey" type="password" autoComplete="off" className={inputCls} placeholder={current?.embedLast4 ? `••••${current.embedLast4}` : ""} />
            </Field>
            <Field label="Embedding model">
              <select name="embedModel" className={inputCls} defaultValue={current?.embedModel ?? policy.embedModels[0]}>
                {policy.embedModels.map((m) => <option key={m} value={m}>{m}{m === "text-embedding-005" ? " (recommended)" : ""}</option>)}
              </select>
            </Field>
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
        {current && <Button type="button" disabled={testing} onClick={() => startTest(async () => setTest(await testAiSettings()))}>{testing ? "Testing…" : "Test connection"}</Button>}
        {current && <Confirm title="Remove your AI settings and keys?" description="AI features stop working for you until you add a key again." confirmLabel="Remove" onConfirm={() => void removeAiSettings()}><Button type="button">Remove</Button></Confirm>}
        <Msg s={state} /> <Msg s={test} />
        {current?.verifiedAt && !test && <span className="text-xs text-muted-foreground">Last worked {current.verifiedAt}</span>}
      </div>
    </form>
  );
}

export function WorkspacesForm({ connected, last4, available }: { connected: boolean; last4: string | null; available: boolean }) {
  const [state, action, pending] = useActionState(saveWorkspacesToken, undefined);
  const [busy, start] = useTransition();
  if (!available) return <p className="px-5 pb-5 text-sm text-muted-foreground">Google Workspace isn’t set up on this server yet. An admin sets WORKSPACES_ACTIONS_URL.</p>;
  return (
    <div className="space-y-3 px-5 pb-5">
      {connected ? (
        <div className="flex items-center gap-3 text-sm">
          <span className="text-green-600">Connected</span><span className="text-muted-foreground">token ends in {last4}</span>
          <Button type="button" disabled={busy} onClick={() => start(() => removeWorkspacesToken())}>Disconnect</Button>
        </div>
      ) : null}
      <form action={action} className="flex flex-wrap items-end gap-2">
        <Field label={connected ? "Replace token" : "Workspaces token"} hint="Copy it from N&T Workspaces. We check it works before saving, and store it encrypted." className="min-w-72 flex-1">
          <input name="token" type="password" autoComplete="off" className={inputCls} required />
        </Field>
        <Button variant="primary" disabled={pending}>{pending ? "Checking…" : "Connect"}</Button>
        <Msg s={state} />
      </form>
    </div>
  );
}

export function DigestToggle({ on, canSend }: { on: boolean; canSend: boolean }) {
  const [busy, start] = useTransition();
  return (
    <label className="flex items-center gap-2 px-5 pb-5 text-sm">
      <input type="checkbox" defaultChecked={on} disabled={busy || !canSend} onChange={(e) => start(() => setDigest(e.target.checked))} />
      Email me a daily digest of alerts on my deals {canSend ? "" : <span className="text-muted-foreground">(connect Google Workspace and link yourself to a team member first)</span>}
    </label>
  );
}

export function NewNoticeToggle({ on, canSend }: { on: boolean; canSend: boolean }) {
  const [busy, start] = useTransition();
  return (
    <label className="flex items-center gap-2 px-5 pb-5 text-sm">
      <input type="checkbox" defaultChecked={on} disabled={busy || !canSend} onChange={(e) => start(() => setNewNoticeEmail(e.target.checked))} />
      Email me when a new IDEAS notice comes in {canSend ? "" : <span className="text-muted-foreground">(connect Google Workspace first)</span>}
    </label>
  );
}

export function TeamLink({ members, current }: { members: { id: string; name: string }[]; current: string | null }) {
  const [busy, start] = useTransition();
  return (
    <div className="px-5 pb-5">
      <Field label="I am this team member" hint="Used for “Only my deals” and your digest.">
        <select className={cn(inputCls, "max-w-sm")} defaultValue={current ?? ""} disabled={busy} onChange={(e) => start(() => linkTeamMember(e.target.value || null))}>
          <option value="">Not linked</option>
          {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </Field>
    </div>
  );
}

export function TokenCreator() {
  const [state, action, pending] = useActionState(createAccessToken, undefined);
  return (
    <form action={action} className="space-y-2 px-5 pb-3">
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Token name" className="min-w-56"><input name="name" className={inputCls} placeholder="e.g. Import script" required /></Field>
        <Field label="Expires after">
          <select name="days" className={inputCls} defaultValue="90"><option value="30">30 days</option><option value="90">90 days</option><option value="180">180 days</option><option value="365">1 year</option></select>
        </Field>
        <Button disabled={pending}>Create token</Button>
        {state?.error && <Msg s={state} />}
      </div>
      {state?.token && (
        <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          Copy this now. It won’t be shown again.
          <div className="mt-2 flex items-center gap-2"><code className="break-all rounded bg-card px-2 py-1 text-xs">{state.token}</code>
            <Button type="button" onClick={() => navigator.clipboard.writeText(state.token!)}><Copy size={14} /></Button></div>
        </div>
      )}
    </form>
  );
}

export function RevokeToken({ id }: { id: string }) {
  const [busy, start] = useTransition();
  return <Button type="button" disabled={busy} aria-label="Revoke" onClick={() => start(() => revokeAccessToken(id))}><Trash2 size={14} /></Button>;
}
