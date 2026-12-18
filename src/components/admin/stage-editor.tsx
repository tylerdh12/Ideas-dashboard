"use client";

import { useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { saveNoBidReasons, saveStages } from "@/app/actions/pipeline";
import { Button, inputCls } from "@/components/ui";
import { KIND_HELP, STAGE_META, STAGES, stageKeyFrom, type PipelineStage } from "@/lib/stages";
import type { NoBidOption } from "@/lib/no-bid";
import { cn } from "@/lib/utils";

const PALETTE = ["#94a3b8", "#38bdf8", "#818cf8", "#3b82f6", "#f59e0b", "#8b5cf6", "#22c55e", "#ef4444", "#71717a", "#14b8a6", "#ec4899"];

function uniqueKey(base: string, taken: Set<string>) {
  let k = base, i = 2;
  while (taken.has(k)) k = `${base}_${i++}`;
  return k;
}

function move<T>(list: T[], i: number, by: number) {
  const j = i + by;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/** Add, rename, recolor, reorder and remove pipeline stages. Each stage counts as a category for reports. */
export function StageEditor({ initial, counts }: { initial: PipelineStage[]; counts: Record<string, number> }) {
  const [list, setList] = useState(initial);
  const [moves, setMoves] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const removed = initial.filter((s) => !list.some((x) => x.key === s.key) && counts[s.key]);
  const set = (i: number, patch: Partial<PipelineStage>) => setList((l) => l.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const add = () => setList((l) => {
    const key = uniqueKey("NEW_STAGE", new Set([...l.map((s) => s.key), ...initial.map((s) => s.key)]));
    const at = Math.max(0, l.findIndex((s) => s.kind === "SUBMITTED"));
    const next = [...l];
    next.splice(at, 0, { key, label: "", color: PALETTE[l.length % PALETTE.length], kind: "PURSUING" });
    return next;
  });
  const save = () => start(async () => {
    // New stages get a key from their name the first time they are saved.
    const taken = new Set(initial.map((s) => s.key));
    const out = list.map((s) => {
      if (taken.has(s.key)) return s;
      const key = uniqueKey(stageKeyFrom(s.label || "Stage"), taken);
      taken.add(key);
      return { ...s, key };
    });
    const r = await saveStages(out, moves);
    if (r?.error) toast.error(r.error);
    else { toast.success(r?.message ?? "Saved"); setList(out); setMoves({}); }
  });

  return (
    <div className="space-y-3 px-5 pb-5">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr><th className="py-2 pr-2 font-medium">Order</th><th className="py-2 pr-2 font-medium">Stage name</th><th className="py-2 pr-2 font-medium">Color</th><th className="py-2 pr-2 font-medium">Counts as</th><th className="py-2 pr-2 text-right font-medium">Deals</th><th /></tr>
          </thead>
          <tbody>
            {list.map((s, i) => (
              <tr key={s.key} className="border-t border-border">
                <td className="py-2 pr-2 whitespace-nowrap">
                  <Button type="button" variant="ghost" className="size-8 p-0" aria-label={`Move ${s.label || "stage"} up`} onClick={() => setList((l) => move(l, i, -1))} disabled={i === 0}><ArrowUp size={14} /></Button>
                  <Button type="button" variant="ghost" className="size-8 p-0" aria-label={`Move ${s.label || "stage"} down`} onClick={() => setList((l) => move(l, i, 1))} disabled={i === list.length - 1}><ArrowDown size={14} /></Button>
                </td>
                <td className="py-2 pr-2"><input aria-label="Stage name" value={s.label} maxLength={40} placeholder="e.g. Legal review" onChange={(e) => set(i, { label: e.target.value })} className={cn(inputCls, "min-w-44")} /></td>
                <td className="py-2 pr-2"><input aria-label="Color" type="color" value={s.color} onChange={(e) => set(i, { color: e.target.value })} className="h-9 w-12 cursor-pointer rounded border border-input bg-transparent" /></td>
                <td className="py-2 pr-2">
                  <select aria-label="Counts as" value={s.kind} onChange={(e) => set(i, { kind: e.target.value as PipelineStage["kind"] })} className={cn(inputCls, "w-auto")} title={KIND_HELP[s.kind]}>
                    {STAGES.map((k) => <option key={k} value={k}>{STAGE_META[k].label}: {KIND_HELP[k]}</option>)}
                  </select>
                </td>
                <td className="py-2 pr-2 text-right tabular text-muted-foreground">{counts[s.key] ?? 0}</td>
                <td className="py-2 text-right">
                  <Button type="button" variant="ghost" className="size-8 p-0 text-muted-foreground hover:text-red-600" aria-label={`Remove ${s.label || "stage"}`} onClick={() => setList((l) => l.filter((_, j) => j !== i))}><Trash2 size={14} /></Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {removed.map((r) => (
        <div key={r.key} className="flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm dark:border-amber-800 dark:bg-amber-950/40">
          <span>Move the {counts[r.key]} deal{counts[r.key] === 1 ? "" : "s"} in <b>{r.label}</b> to</span>
          <select aria-label={`New stage for deals in ${r.label}`} value={moves[r.key] ?? ""} onChange={(e) => setMoves((m) => ({ ...m, [r.key]: e.target.value }))} className={cn(inputCls, "w-auto")}>
            <option value="">Pick a stage…</option>
            {list.filter((s) => initial.some((x) => x.key === s.key)).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="secondary" onClick={add}><Plus size={14} /> Add stage</Button>
        <Button type="button" onClick={save} disabled={pending}>{pending ? "Saving…" : "Save stages"}</Button>
        <Button type="button" variant="ghost" onClick={() => { setList(initial); setMoves({}); }} disabled={pending}>Undo changes</Button>
      </div>
    </div>
  );
}

/** Rename, add and retire no-bid reasons. Retired reasons stay on old deals and in reports. */
export function NoBidReasonEditor({ initial }: { initial: NoBidOption[] }) {
  const [list, setList] = useState(initial);
  const [pending, start] = useTransition();
  const set = (i: number, patch: Partial<NoBidOption>) => setList((l) => l.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const save = () => start(async () => {
    const taken = new Set(initial.map((r) => r.key));
    const out = list.filter((r) => taken.has(r.key) || r.label.trim()).map((r) => {
      if (taken.has(r.key)) return r;
      const key = uniqueKey(stageKeyFrom(r.label), taken);
      taken.add(key);
      return { ...r, key };
    });
    const res = await saveNoBidReasons(out);
    if (res?.error) toast.error(res.error);
    else { toast.success("Saved"); setList(out); }
  });
  return (
    <div className="space-y-3 px-5 pb-5">
      <ul className="space-y-2">
        {list.map((r, i) => (
          <li key={r.key} className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="ghost" className="size-8 p-0" aria-label="Move up" onClick={() => setList((l) => move(l, i, -1))} disabled={i === 0}><ArrowUp size={14} /></Button>
            <Button type="button" variant="ghost" className="size-8 p-0" aria-label="Move down" onClick={() => setList((l) => move(l, i, 1))} disabled={i === list.length - 1}><ArrowDown size={14} /></Button>
            <input aria-label="Reason" value={r.label} maxLength={80} placeholder="New reason" onChange={(e) => set(i, { label: e.target.value })} className={cn(inputCls, "max-w-sm", !r.active && "text-muted-foreground line-through")} />
            {r.key === "OTHER" ? <span className="text-xs text-muted-foreground">Always offered, with a text box</span> : (
              <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
                <input type="checkbox" checked={r.active} onChange={(e) => set(i, { active: e.target.checked })} /> Offered
              </label>
            )}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="secondary" onClick={() => setList((l) => [...l.filter((r) => r.key !== "OTHER"), { key: `NEW_${Date.now()}`, label: "", active: true }, ...l.filter((r) => r.key === "OTHER")])}><Plus size={14} /> Add reason</Button>
        <Button type="button" onClick={save} disabled={pending}>{pending ? "Saving…" : "Save reasons"}</Button>
      </div>
      <p className="text-xs text-muted-foreground">Untick &ldquo;Offered&rdquo; to retire a reason. Deals that already used it keep it, and it still shows in reports.</p>
    </div>
  );
}
