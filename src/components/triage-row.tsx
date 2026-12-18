"use client";

import { useState, useTransition } from "react";
import { triage } from "@/app/actions/opportunity";
import { Button, inputCls } from "@/components/ui";
import { cn } from "@/lib/utils";

export function TriageButtons({ id, members, suggested }: { id: string; members: { id: string; name: string }[]; suggested?: string }) {
  const [owner, setOwner] = useState(suggested ?? "");
  const [pending, start] = useTransition();
  const [done, setDone] = useState<string | null>(null);
  if (done) return <span className="text-xs text-muted-foreground">{done}</span>;
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <select className={cn(inputCls, "h-7 w-40 text-xs")} value={owner} onChange={(e) => setOwner(e.target.value)} aria-label="Owner">
        <option value="">Assign later</option>
        {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
      <Button className="h-7 text-xs" variant="primary" disabled={pending} onClick={() => start(async () => { await triage(id, "keep", owner || undefined); setDone("Kept for review"); })}>Keep</Button>
      <Button className="h-7 text-xs" disabled={pending} onClick={() => start(async () => { await triage(id, "archive"); setDone("Passed"); })}>Pass</Button>
    </div>
  );
}
