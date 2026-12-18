"use client";

import { useEffect, useState } from "react";
import { ShieldAlert, X } from "lucide-react";

const KEY = "cui-banner-dismissed";
const today = () => new Date().toISOString().slice(0, 10);

/** App-wide CUI reminder. Shows once a day until dismissed (Tyler, Dec 18: warn people about CUI). */
export function CuiBanner() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    // Read after mount so server and client render the same markup.
    const t = setTimeout(() => setShow(localStorage.getItem(KEY) !== today()), 0);
    return () => clearTimeout(t);
  }, []);
  if (!show) return null;
  return (
    <div role="note" className="flex items-start gap-2 border-b border-amber-300 bg-amber-50 px-6 py-2 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
      <ShieldAlert size={16} className="mt-0.5 shrink-0" />
      <p className="flex-1">
        <b className="font-medium">Handle CUI with care.</b> Mark any deal or document that contains Controlled Unclassified Information as CUI.
        CUI is never sent to AI, copied to Google Drive or shown in the Google Sheet mirror, and nothing in this demo has had legal review yet.
      </p>
      <button type="button" aria-label="Dismiss for today" className="rounded p-0.5 hover:bg-amber-100 dark:hover:bg-amber-900" onClick={() => { localStorage.setItem(KEY, today()); setShow(false); }}><X size={14} /></button>
    </div>
  );
}
