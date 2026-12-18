"use client";

import { useState, useTransition } from "react";
import { Presentation } from "lucide-react";
import { exportReportToSlides } from "@/app/actions/integrations";
import { Button } from "@/components/ui";

export function SlidesExport() {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ error?: string; url?: string }>();
  return (
    <div className="flex items-center gap-2 text-sm">
      {msg?.url && <a className="underline" href={msg.url} target="_blank" rel="noreferrer noopener">Open the deck</a>}
      {msg?.error && <span className="text-red-600">{msg.error}</span>}
      <Button disabled={pending} onClick={() => start(async () => setMsg(await exportReportToSlides()))}>
        <Presentation size={15} /> {pending ? "Building deck…" : "Export to Google Slides"}
      </Button>
    </div>
  );
}
