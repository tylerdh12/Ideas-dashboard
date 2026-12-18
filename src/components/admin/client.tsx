"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { ImportResult } from "@/lib/import";
import { importCsv, inviteUser, resolveAlias, retryJob, runTrackerSync, saveMember, setMemberActive, setUserActive, setUserRole, startViewAs } from "@/app/actions/admin";
import { Button, Card, Field, inputCls } from "@/components/ui";
import { cn } from "@/lib/utils";

type Res = { ok: true } | { ok: false; error: string };
const Err = ({ r }: { r?: Res }) => (r && !r.ok ? <span className="text-sm text-red-600">{r.error}</span> : null);

function ImportSummary({ r }: { r: ImportResult }) {
  return (
    <Card className="p-4 text-sm">
      <div className="flex flex-wrap gap-4">
        <span><b>{r.rowsRead}</b> rows read</span><span><b>{r.created}</b> new</span><span><b>{r.updated}</b> updated</span>
        <span><b>{r.unchanged}</b> unchanged</span><span><b>{r.merged}</b> duplicate rows merged</span>
      </div>
      {!!r.errors.length && <ul className="mt-2 list-disc pl-5 text-red-600">{r.errors.slice(0, 20).map((e, i) => <li key={i}>{e.row ? `Row ${e.row}: ` : ""}{e.message}</li>)}</ul>}
      {!!r.unresolvedOwners.length && <p className="mt-2 text-amber-600">Owner names we couldn’t match: {r.unresolvedOwners.slice(0, 15).join(", ")}. Map them on Team &amp; Owners.</p>}
      {!!r.preview.length && (
        <details className="mt-2"><summary className="cursor-pointer text-muted-foreground">Show changes ({r.preview.length})</summary>
          <ul className="mt-1 max-h-72 overflow-y-auto text-xs">{r.preview.filter((p) => p.action !== "unchanged").map((p) => <li key={p.ideasId} className="py-0.5"><b>{p.action}</b> {p.ideasId} {p.title}{p.changes ? ` (${p.changes.join(", ")})` : ""}</li>)}</ul>
        </details>
      )}
    </Card>
  );
}

export function ImportPanel({ trackerConfigured }: { trackerConfigured: boolean }) {
  const [res, setRes] = useState<{ ok: true; result: ImportResult; applied: boolean } | { ok: false; error: string }>();
  const [pending, start] = useTransition();
  const [file, setFile] = useState<File | null>(null);
  const router = useRouter();
  const run = (apply: boolean) => start(async () => {
    const fd = new FormData();
    if (file) fd.set("file", file);
    const r = await importCsv(fd, !apply);
    setRes(r.ok ? { ...r, applied: apply } : r);
    if (apply) router.refresh();
  });
  const sync = (apply: boolean) => start(async () => {
    const r = await runTrackerSync(!apply);
    setRes(r.ok ? { ...r, applied: apply } : r);
    if (apply) router.refresh();
  });
  return (
    <div className="space-y-4">
      <Card className="space-y-3 p-5">
        <div className="font-semibold">Upload a CSV</div>
        <p className="text-sm text-muted-foreground">Columns are matched by name (IDEAS ID, Title, Agency, Due date, Value, Owner, Status…). Preview first; nothing changes until you apply. Fields someone edited in the app are never overwritten.</p>
        <input type="file" accept=".csv,text/csv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-sm" />
        <div className="flex gap-2">
          <Button disabled={!file || pending} onClick={() => run(false)}>Preview</Button>
          <Button variant="primary" disabled={!file || pending || !(res?.ok && !res.applied)} onClick={() => run(true)}>Apply</Button>
        </div>
      </Card>
      {trackerConfigured && (
        <Card className="space-y-3 p-5">
          <div className="font-semibold">Sync from the tracker sheet</div>
          <p className="text-sm text-muted-foreground">Pulls the published tracker link set by your server admin. Runs on its own schedule too.</p>
          <div className="flex gap-2"><Button disabled={pending} onClick={() => sync(false)}>Preview sync</Button><Button variant="primary" disabled={pending} onClick={() => sync(true)}>Sync now</Button></div>
        </Card>
      )}
      {pending && <p className="text-sm text-muted-foreground">Working…</p>}
      {res && !res.ok && <p className="text-sm text-red-600">{res.error}</p>}
      {res?.ok && <><p className="text-sm font-medium">{res.applied ? "Applied" : "Preview (nothing saved yet)"}</p><ImportSummary r={res.result} /></>}
    </div>
  );
}

export function MemberForm({ member }: { member?: { id: string; name: string; email: string | null; capacity: number } }) {
  const [r, setR] = useState<Res>();
  const [pending, start] = useTransition();
  return (
    <form className="flex flex-wrap items-end gap-2" action={(fd) => start(async () => setR(await saveMember(member?.id ?? null, fd)))}>
      <Field label="Name"><input name="name" defaultValue={member?.name} className={inputCls} required /></Field>
      <Field label="Work email (optional)"><input name="email" type="email" defaultValue={member?.email ?? ""} className={inputCls} /></Field>
      <Field label="Capacity (active deals)"><input name="capacity" type="number" min={1} max={200} defaultValue={member?.capacity ?? 15} className={cn(inputCls, "w-24")} /></Field>
      <Button variant={member ? "secondary" : "primary"} disabled={pending}>{member ? "Save" : "Add member"}</Button>
      <Err r={r} />
    </form>
  );
}

export function MemberActive({ id, active }: { id: string; active: boolean }) {
  const [pending, start] = useTransition();
  return <Button disabled={pending} onClick={() => start(() => setMemberActive(id, !active))}>{active ? "Deactivate" : "Reactivate"}</Button>;
}

export function AliasResolver({ id, members }: { id: string; members: { id: string; name: string }[] }) {
  const [pending, start] = useTransition();
  return (
    <select className={cn(inputCls, "w-56")} defaultValue="" disabled={pending} onChange={(e) => { const v = e.target.value; if (v) start(() => resolveAlias(id, v === "__none" ? null : v)); }}>
      <option value="" disabled>Who is this?</option>
      <option value="__none">Nobody (placeholder like TBD)</option>
      {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
    </select>
  );
}

const ROLE_OPTIONS = [
  { v: "VIEWER", l: "Read-only" }, { v: "EDITOR", l: "User" }, { v: "ADMIN", l: "Admin" }, { v: "DEVELOPER", l: "Developer" },
] as const;

export function InviteForm({ canDeveloper }: { canDeveloper: boolean }) {
  const [r, setR] = useState<Res>();
  const [pending, start] = useTransition();
  return (
    <form className="flex flex-wrap items-end gap-2" action={(fd) => start(async () => setR(await inviteUser(fd)))}>
      <Field label="Work email"><input name="email" type="email" required className={cn(inputCls, "w-64")} /></Field>
      <Field label="Name"><input name="name" className={inputCls} /></Field>
      <Field label="Access">
        <select name="role" className={inputCls} defaultValue="EDITOR">{ROLE_OPTIONS.filter((o) => canDeveloper || o.v !== "DEVELOPER").map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}</select>
      </Field>
      <Button variant="primary" disabled={pending}>Invite</Button>
      {r?.ok ? <span className="text-sm text-green-600">Invited. They can sign in now.</span> : <Err r={r} />}
    </form>
  );
}

export function UserControls({ id, role, active, canDeveloper, self }: { id: string; role: string; active: boolean; canDeveloper: boolean; self: boolean }) {
  const [r, setR] = useState<Res>();
  const [pending, start] = useTransition();
  const locked = role === "DEVELOPER" && !canDeveloper;
  return (
    <div className="flex items-center justify-end gap-2">
      <select className={cn(inputCls, "w-32")} defaultValue={role} disabled={pending || locked} onChange={(e) => start(async () => setR(await setUserRole(id, e.target.value as "VIEWER")))}>
        {ROLE_OPTIONS.filter((o) => canDeveloper || o.v !== "DEVELOPER" || role === "DEVELOPER").map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
      </select>
      {!self && <Button disabled={pending || locked} onClick={() => start(async () => setR(await setUserActive(id, !active)))}>{active ? "Suspend" : "Restore"}</Button>}
      <Err r={r} />
    </div>
  );
}

export function RetryJob({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return <Button disabled={pending} onClick={() => start(() => retryJob(id))}>Retry</Button>;
}

export function ViewAsButton({ id }: { id: string }) {
  const [r, setR] = useState<Res>();
  const [pending, start] = useTransition();
  const router = useRouter();
  return <span className="flex items-center gap-2"><Button disabled={pending} onClick={() => start(async () => { const x = await startViewAs(id); setR(x); if (x.ok) router.push("/"); })}>View as</Button><Err r={r} /></span>;
}
