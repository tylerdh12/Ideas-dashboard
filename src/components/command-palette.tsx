"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { FileText, LayoutGrid, Sparkles } from "lucide-react";
import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { askPipeline, searchDeals } from "@/app/actions/search";

const PAGES = [
  ["Overview", "/"], ["Pipeline", "/pipeline"], ["Opportunities", "/opportunities"], ["Intake queue", "/intake"],
  ["Pursuits", "/opportunities?stage=pursuits"], ["Compare deals", "/compare"], ["Analytics", "/analytics"],
  ["Win / Loss", "/analytics?tab=winloss"], ["Coverage", "/analytics?tab=coverage"], ["Risk & Value", "/risk"],
  ["Alerts", "/alerts"], ["Tasks", "/tasks"], ["Notifications", "/notifications"], ["Add opportunity", "/opportunities/new"], ["Data Import", "/admin/import"],
  ["Team & Owners", "/admin/team"], ["Users & Access", "/admin/users"], ["Audit Log", "/admin/audit"], ["Alert rules & emails", "/admin/settings"], ["Outcome inbox", "/admin/outcomes"], ["Profile", "/profile"],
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
    <CommandDialog open={open} onOpenChange={onOpenChange} title="Command menu" description="Search deals, jump to a page or ask a question">
      <Command shouldFilter={false} label="Command menu">
        <CommandInput value={q} onValueChange={(v) => { setQ(v); setError(null); }} placeholder="Search deals or pages…" />
        <CommandList>
          <CommandEmpty>No matches.</CommandEmpty>
          {aiEnabled && q.trim().length > 8 && (
            <CommandGroup heading="Ask">
              <CommandItem value="__ask" onSelect={() => start(async () => { const r = await askPipeline(q); if (r.url) go(r.url); else setError(r.error ?? "No answer"); })}>
                <Sparkles /> {pending ? "Thinking…" : `Ask the pipeline: "${q}"`}
              </CommandItem>
              <div className="px-2 py-1 text-xs text-amber-700 dark:text-amber-400">Your question goes to a Gemini model. Don&rsquo;t type CUI.</div>
              {error && <div role="alert" className="px-2 py-1 text-xs text-red-600">{error}</div>}
            </CommandGroup>
          )}
          {q.trim().length >= 2 && deals.length > 0 && (
            <CommandGroup heading="Deals">
              {deals.map((d) => (
                <CommandItem key={d.id} value={d.id} onSelect={() => go(`/opportunities/${d.id}`)}>
                  <FileText />
                  <div className="min-w-0">
                    <div className="truncate">{d.title}</div>
                    <div className="text-xs text-muted-foreground">{d.ideasId}</div>
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          <CommandGroup heading="Pages">
            {PAGES.filter(([l]) => l.toLowerCase().includes(q.toLowerCase())).map(([label, href]) => (
              <CommandItem key={href} value={href} onSelect={() => go(href)}>
                <LayoutGrid /> {label}
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
