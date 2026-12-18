"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { searchByMeaning } from "@/app/actions/semantic";
import { Button, Card, Empty, inputCls } from "@/components/ui";
import { cn } from "@/lib/utils";

const VIA: Record<string, string> = { DEAL: "deal details", NOTE: "a note", DOCUMENT: "a document" };

export function SemanticSearch({ hasKey, indexed }: { hasKey: boolean; indexed: number }) {
  const [q, setQ] = useState("");
  const [res, setRes] = useState<Awaited<ReturnType<typeof searchByMeaning>>>();
  const [pending, start] = useTransition();
  if (!hasKey) return <Card><Empty title="Add your embeddings key first">Go to <Link className="underline" href="/profile">your profile</Link> and paste a Workspaces embeddings key (text-embedding-005).</Empty></Card>;
  return (
    <div className="space-y-4">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); start(async () => setRes(await searchByMeaning(q))); }}>
        <input className={cn(inputCls, "h-9")} value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. fiber upgrades at Army bases in Texas due this quarter" />
        <Button variant="primary" disabled={pending}>{pending ? "Searching…" : "Search"}</Button>
      </form>
      <p className="text-xs text-muted-foreground">{indexed.toLocaleString()} passages indexed. New and edited deals are indexed in the background within a minute or two.</p>
      {res?.error && <p className="text-sm text-red-600">{res.error}</p>}
      {res?.results && (
        <Card>
          {res.results.length ? (
            <ul className="divide-y divide-border">
              {res.results.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <Link href={`/opportunities/${r.id}`} className="min-w-0 hover:underline"><div className="truncate font-medium">{r.title}</div><div className="text-xs text-muted-foreground">{r.ideasId} · matched {VIA[r.via] ?? r.via}</div></Link>
                  <span className="tabular text-xs text-muted-foreground">{Math.round(r.score * 100)}%</span>
                </li>
              ))}
            </ul>
          ) : <Empty title="No matches yet" />}
        </Card>
      )}
    </div>
  );
}
