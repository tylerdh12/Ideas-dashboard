"use client";

import { Command } from "cmdk";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Sparkles } from "lucide-react";
import { askPipeline, searchDeals } from "@/app/actions/search";

const PAGES = [
  ["Overview", "/"], ["Pipeline", "/pipeline"], ["Opportunities", "/opportunities"], ["Intake queue", "/intake"],
  ["Pursuits", "/opportunities?stage=pursuits"], ["Compare deals", "/compare"], ["Analytics", "/analytics"],
  ["Win / Loss", "/analytics?tab=winloss"], ["Coverage", "/analytics?tab=coverage"], ["Risk & Value", "/risk"],
  ["Alerts", "/alerts"], ["Add opportunity", "/opportunities/new"], ["Data Import", "/admin/import"],
  ["Team & Owners", "/admin/team"], ["Users & Access", "/admin/users"], ["Audit Log", "/admin/audit"],
];

export function CommandPalette({ open, onOpenChange, aiEnabled }: { open: boolean; onOpenChange: (o: boolean) => void; aiEnabled: boolean }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [deals, setDeals] = useState<{ id: string; title: string; ideasId: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (q.trim().length < 2) return;
    const t = setTimeout(() => searchDeals(q).then(setDeals).catch(() => setDeals([])), 200);
    return () => clearTimeout(t);
  }, [q]);

  const go = (url: string) => {
    onOpenChange(false);
    setQ("");
    router.push(url);
  };

  return (
    <Command.Dialog
      open={open}
      onOpenChange={onOpenChange}
      label="Command menu"
      shouldFilter={false}
      className="fixed top-[15%] left-1/2 z-50 w-[min(640px,92vw)] -translate-x-1/2 overflow-hidden rounded-xl border border-border bg-panel shadow-2xl"
      overlayClassName="fixed inset-0 z-40 bg-black/40"
    >
      <Command.Input value={q} onValueChange={(v) => { setQ(v); setError(null); }} placeholder="Search deals or pages…" className="h-12 w-full border-b border-border bg-transparent px-4 outline-none" />
      <Command.List className="max-h-[400px] overflow-y-auto p-2">
        {aiEnabled && q.trim().length > 8 && (
          <Command.Group heading="Ask">
            <Command.Item
              onSelect={() => start(async () => { const r = await askPipeline(q); if (r.url) go(r.url); else setError(r.error ?? "No answer"); })}
              className="flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 data-[selected=true]:bg-muted"
            >
              <Sparkles size={14} /> {pending ? "Thinking…" : `Ask the pipeline: "${q}"`}
            </Command.Item>
            {error && <div className="px-3 py-1 text-xs text-red-600">{error}</div>}
          </Command.Group>
        )}
        {q.trim().length >= 2 && deals.length > 0 && (
          <Command.Group heading="Deals">
            {deals.map((d) => (
              <Command.Item key={d.id} value={d.id} onSelect={() => go(`/opportunities/${d.id}`)} className="cursor-pointer rounded-md px-3 py-2 data-[selected=true]:bg-muted">
                <div className="truncate">{d.title}</div>
                <div className="text-xs text-fg-muted">{d.ideasId}</div>
              </Command.Item>
            ))}
          </Command.Group>
        )}
        <Command.Group heading="Pages">
          {PAGES.filter(([l]) => l.toLowerCase().includes(q.toLowerCase())).map(([label, href]) => (
            <Command.Item key={href} value={href} onSelect={() => go(href)} className="cursor-pointer rounded-md px-3 py-2 data-[selected=true]:bg-muted">
              {label}
            </Command.Item>
          ))}
        </Command.Group>
      </Command.List>
    </Command.Dialog>
  );
}
