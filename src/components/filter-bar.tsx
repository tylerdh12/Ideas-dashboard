"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Download, Search, SlidersHorizontal, X } from "lucide-react";
import { STAGE_GROUPS, STAGE_META, STAGES } from "@/lib/stages";
import { inputCls } from "./ui";

export function FilterBar({
  members,
  agencies,
  accounts = [],
  count,
  total,
  exportable = true,
  showStage = true,
}: {
  members: { id: string; name: string }[];
  agencies: { id: string; name: string }[];
  accounts?: string[];
  count: number;
  total: number;
  exportable?: boolean;
  showStage?: boolean;
}) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [q, setQ] = useState(sp.get("q") ?? "");

  const set = (key: string, value: string) => {
    const p = new URLSearchParams(sp.toString());
    if (value) p.set(key, value); else p.delete(key);
    router.replace(`${path}${p.toString() ? `?${p}` : ""}`, { scroll: false });
  };
  useEffect(() => {
    const t = setTimeout(() => { if ((sp.get("q") ?? "") !== q) set("q", q); }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const MORE = ["account", "crm", "ack", "flag", "from", "to", "closed"];
  const moreCount = MORE.filter((k) => sp.get(k)).length;
  const [showMore, setShowMore] = useState(moreCount > 0);
  const active = ["q", "owner", "stage", "agency", "due", ...MORE].some((k) => sp.get(k));
  const year = new Date().getFullYear();
  const sel = "h-8 rounded-md border border-border bg-panel px-2 text-sm";
  const exportHref = `/api/export${sp.toString() ? `?${sp}` : ""}`;

  return (
    <div className="mb-5 flex flex-wrap items-center gap-2">
      <div className="relative w-full max-w-xs">
        <Search size={14} className="pointer-events-none absolute top-2.5 left-2.5 text-fg-muted" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, ID, TSR, owner…" className={`${inputCls} pl-8`} />
      </div>
      <select aria-label="Owner" className={sel} value={sp.get("owner") ?? ""} onChange={(e) => set("owner", e.target.value)}>
        <option value="">All owners</option>
        <option value="unassigned">Unassigned</option>
        {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
      {showStage && (
        <select aria-label="Stage" className={sel} value={sp.get("stage") ?? ""} onChange={(e) => set("stage", e.target.value)}>
          <option value="">All stages</option>
          {Object.entries(STAGE_GROUPS).map(([k, g]) => <option key={k} value={k}>{g.label}</option>)}
          <option disabled>──────────</option>
          {STAGES.map((s) => <option key={s} value={s}>{STAGE_META[s].label}</option>)}
        </select>
      )}
      <select aria-label="Agency" className={sel} value={sp.get("agency") ?? ""} onChange={(e) => set("agency", e.target.value)}>
        <option value="">All agencies</option>
        {agencies.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>
      <select aria-label="Due date" className={sel} value={sp.get("due") ?? ""} onChange={(e) => set("due", e.target.value)}>
        <option value="">Any due date</option>
        <option value="overdue">Overdue</option>
        <option value="7">Next 7 days</option>
        <option value="14">Next 14 days</option>
        <option value="30">Next 30 days</option>
        <option value="none">No due date</option>
      </select>
      <button type="button" onClick={() => setShowMore((v) => !v)} aria-expanded={showMore} className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-fg-muted hover:bg-muted">
        <SlidersHorizontal size={14} /> More filters{moreCount ? ` (${moreCount})` : ""}
      </button>
      {active && (
        <button onClick={() => { setQ(""); router.replace(path); }} className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-fg-muted hover:bg-muted">
          <X size={14} /> Clear
        </button>
      )}
      <div className="flex-1" />
      <span className="text-xs text-fg-muted tabular">{count === total ? `${total} opportunities` : `${count} of ${total} opportunities`}</span>
      {exportable && (
        <a href={exportHref} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-panel px-3 font-medium hover:bg-muted">
          <Download size={14} /> Export CSV
        </a>
      )}
      {showMore && (
        <div className="flex w-full flex-wrap items-center gap-2 rounded-md border border-border bg-panel p-2">
          {accounts.length > 0 && (
            <select aria-label="Account" className={sel} value={sp.get("account") ?? ""} onChange={(e) => set("account", e.target.value)}>
              <option value="">All accounts</option>
              {accounts.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          )}
          <select aria-label="Opportunity ID" className={sel} value={sp.get("crm") ?? ""} onChange={(e) => set("crm", e.target.value)}>
            <option value="">Any Opportunity ID</option>
            <option value="has">Has an Opportunity ID</option>
            <option value="missing">Missing Opportunity ID</option>
          </select>
          <select aria-label="Sales follow-up" className={sel} value={sp.get("ack") ?? ""} onChange={(e) => set("ack", e.target.value)}>
            <option value="">Any sales follow-up</option>
            <option value="NOT_SENT">Not sent to sales</option>
            <option value="PENDING">Waiting on sales</option>
            <option value="ACKNOWLEDGED">Acknowledged</option>
            <option value="DECLINED">Declined by sales</option>
          </select>
          <select aria-label="Flag" className={sel} value={sp.get("flag") ?? ""} onChange={(e) => set("flag", e.target.value)}>
            <option value="">Any flag</option>
            <option value="rereview">Needs re-review</option>
            <option value="reversed">Reversed to no-bid</option>
            <option value="location">Location to check</option>
            <option value="lpta">LPTA</option>
            <option value="einv">E-invoicing</option>
            <option value="cui">Marked CUI</option>
          </select>
          <label className="flex items-center gap-1 text-xs text-fg-muted">Added from
            <input type="date" className={sel} value={sp.get("from") ?? ""} onChange={(e) => set("from", e.target.value)} />
          </label>
          <label className="flex items-center gap-1 text-xs text-fg-muted">to
            <input type="date" className={sel} value={sp.get("to") ?? ""} onChange={(e) => set("to", e.target.value)} />
          </label>
          <select aria-label="Closed in year" className={sel} value={sp.get("closed") ?? ""} onChange={(e) => set("closed", e.target.value)}>
            <option value="">Closed in any year</option>
            {[year, year - 1, year - 2].map((y) => <option key={y} value={String(y)}>Closed in {y} (year-end closeout)</option>)}
          </select>
        </div>
      )}
    </div>
  );
}
