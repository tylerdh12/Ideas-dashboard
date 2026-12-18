"use client";

import { useState, useTransition } from "react";
import { FileText, Loader2, ShieldAlert, Sparkles, Target } from "lucide-react";
import { runAi, type AiKind } from "@/app/actions/ai";
import { saveTextToDrive } from "@/app/actions/integrations";
import { Badge, Button } from "@/components/ui";
import { AiDetailsResult } from "./workflow-bits";
import { ListChecks } from "lucide-react";

type Brief = { summary: string; serviceType: string; bandwidth: string | null; sites: string[]; keyDates: string[]; openQuestions: string[] };
type Bid = { recommendation: string; confidence: string; winOdds: string; scores: Record<string, number>; rationale: string; similarOutcomes: string };
type Risks = { risks: { risk: string; severity: string; mitigation: string }[] };
type Outline = { sections: { heading: string; points: string[] }[]; complianceChecklist: string[] };

const List = ({ items }: { items: string[] }) => <ul className="list-disc space-y-0.5 pl-5">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>;

function outlineText(o: Outline) {
  return [...o.sections.flatMap((s) => [s.heading, ...s.points.map((p) => `  • ${p}`), ""]), "Compliance checklist", ...o.complianceChecklist.map((c) => `  ☐ ${c}`)].join("\n");
}

export function AiPanel({ id, title, cachedBrief, workspaces }: { id: string; title: string; cachedBrief: Brief | null; workspaces: boolean }) {
  const [pending, start] = useTransition();
  const [running, setRunning] = useState<AiKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [brief, setBrief] = useState<Brief | null>(cachedBrief);
  const [bid, setBid] = useState<Bid | null>(null);
  const [risks, setRisks] = useState<Risks | null>(null);
  const [outline, setOutline] = useState<Outline | null>(null);
  const [details, setDetails] = useState<Parameters<typeof AiDetailsResult>[0]["r"] | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [noCui, setNoCui] = useState(false);

  const go = (k: AiKind) => start(async () => {
    setRunning(k); setError(null);
    const r = await runAi(id, k, noCui);
    setRunning(null);
    if (!r.ok) return setError(r.error);
    if (k === "brief") setBrief(r.result as Brief);
    if (k === "bid") setBid(r.result as Bid);
    if (k === "risks") setRisks(r.result as Risks);
    if (k === "outline") setOutline(r.result as Outline);
    if (k === "details") setDetails(r.result as Parameters<typeof AiDetailsResult>[0]["r"]);
  });
  const btn = (k: AiKind, label: string, icon: React.ReactNode) => (
    <Button disabled={pending || !noCui} onClick={() => go(k)}>{running === k ? <Loader2 size={14} className="animate-spin" /> : icon} {label}</Button>
  );

  return (
    <div className="space-y-4">
      <div role="note" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950/40">
        <p className="font-medium text-amber-900 dark:text-amber-200">CUI warning</p>
        <p className="mt-1 text-amber-900/90 dark:text-amber-200/90">AI tools send this deal&rsquo;s details and notes to a Gemini model. Controlled Unclassified Information must never be sent. If this deal or its notes contain CUI, mark the deal as CUI instead and AI turns off.</p>
        <label className="mt-2 flex items-center gap-2 font-medium text-amber-950 dark:text-amber-100">
          <input type="checkbox" checked={noCui} onChange={(e) => setNoCui(e.target.checked)} /> This deal has no CUI
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        {btn("brief", "Summarize", <Sparkles size={14} />)}
        {btn("bid", "Go/no-go + odds", <Target size={14} />)}
        {btn("risks", "Risks", <ShieldAlert size={14} />)}
        {btn("outline", "Capture outline", <FileText size={14} />)}
        {btn("details", "Agency, location & owner", <ListChecks size={14} />)}
      </div>
      <p className="text-xs text-muted-foreground">Runs on your own model and key (Profile → AI). AI output is a starting point; check it before you rely on it.</p>
      {error && <p className="text-red-600">{error}</p>}

      {details && (
        <section className="space-y-2">
          <h3 className="font-semibold">Agency, location and owner</h3>
          <AiDetailsResult id={id} r={details} />
        </section>
      )}
      {brief && (
        <section className="space-y-2">
          <h3 className="font-semibold">Brief</h3>
          <p>{brief.summary}</p>
          <div className="flex flex-wrap gap-2"><Badge>{brief.serviceType}</Badge>{brief.bandwidth && <Badge>{brief.bandwidth}</Badge>}</div>
          {brief.sites.length > 0 && <div><div className="text-xs font-medium text-muted-foreground">Sites</div><List items={brief.sites} /></div>}
          {brief.keyDates.length > 0 && <div><div className="text-xs font-medium text-muted-foreground">Key dates</div><List items={brief.keyDates} /></div>}
          {brief.openQuestions.length > 0 && <div><div className="text-xs font-medium text-muted-foreground">Open questions</div><List items={brief.openQuestions} /></div>}
        </section>
      )}
      {bid && (
        <section className="space-y-2">
          <h3 className="font-semibold">Go/no-go suggestion</h3>
          <div className="flex flex-wrap gap-2">
            <Badge>{bid.recommendation.replace("_", " ").toLowerCase()}</Badge>
            <Badge>confidence: {bid.confidence}</Badge>
            <Badge>win odds: {bid.winOdds}</Badge>
            {Object.entries(bid.scores).map(([k, v]) => <Badge key={k}>{k} {v}/5</Badge>)}
          </div>
          <p>{bid.rationale}</p>
          <p className="text-muted-foreground"><span className="font-medium">Past similar deals:</span> {bid.similarOutcomes}</p>
          <p className="text-xs text-muted-foreground">Suggested scores aren’t saved. Enter the ones you agree with in the scorecard.</p>
        </section>
      )}
      {risks && (
        <section>
          <h3 className="mb-2 font-semibold">Risks</h3>
          <table className="w-full text-sm"><tbody>
            {risks.risks.map((r, i) => (
              <tr key={i} className="border-b border-border align-top last:border-0">
                <td className="py-1.5 pr-3"><Badge>{r.severity}</Badge></td><td className="py-1.5 pr-3">{r.risk}</td><td className="py-1.5 text-muted-foreground">{r.mitigation}</td>
              </tr>
            ))}
          </tbody></table>
        </section>
      )}
      {outline && (
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold">Capture outline</h3>
            {workspaces && (
              <Button disabled={pending} onClick={() => start(async () => { const r = await saveTextToDrive(id, `Capture outline - ${title}`, outlineText(outline)); setSaved(r.url ?? r.error ?? null); })}>
                Save as Google Doc
              </Button>
            )}
          </div>
          {saved && (saved.startsWith("http") ? <a className="text-sm underline" href={saved} target="_blank" rel="noreferrer noopener">Open the Doc</a> : <p className="text-red-600">{saved}</p>)}
          {outline.sections.map((s, i) => <div key={i}><div className="font-medium">{s.heading}</div><List items={s.points} /></div>)}
          <div><div className="font-medium">Compliance checklist</div><List items={outline.complianceChecklist} /></div>
        </section>
      )}
    </div>
  );
}
