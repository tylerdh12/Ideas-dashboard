"use client";

import { useState, useTransition } from "react";
import { CheckCircle2 } from "lucide-react";
import { createExtensionToken } from "@/app/actions/profile";
import { Button, Card } from "@/components/ui";

type ChromeLike = { runtime?: { sendMessage?: (id: string, msg: unknown, cb: (r: { ok?: boolean } | undefined) => void) => void; lastError?: unknown } };

export function ExtensionConnect({ extId }: { extId: string | null }) {
  const [state, setState] = useState<"idle" | "done" | "error">("idle");
  const [err, setErr] = useState("");
  const [busy, start] = useTransition();

  if (!extId) {
    return (
      <Card className="max-w-xl p-6 text-sm">
        <ol className="list-decimal space-y-2 pl-5">
          <li>Install the IDEAS Saver extension (your admin can push it to everyone’s Chrome, or see the setup guide).</li>
          <li>Click its icon in the Chrome toolbar and press <b>Connect</b>.</li>
          <li>You’ll land back here and it connects by itself.</li>
        </ol>
      </Card>
    );
  }

  const connect = () => start(async () => {
    const r = await createExtensionToken();
    if (!r.token) { setState("error"); setErr(r.error ?? "Couldn't create a token"); return; }
    const chrome = (globalThis as { chrome?: ChromeLike }).chrome;
    if (!chrome?.runtime?.sendMessage) { setState("error"); setErr("Open this page in Chrome with the extension installed."); return; }
    chrome.runtime.sendMessage(extId, { type: "ideas-connect", token: r.token, user: r.user }, (res) => {
      if (res?.ok) setState("done");
      else { setState("error"); setErr("The extension didn't answer. Make sure it's installed and enabled, then try again."); }
    });
  });

  return (
    <Card className="max-w-xl p-6 text-sm">
      {state === "done" ? (
        <div className="flex items-start gap-3">
          <CheckCircle2 className="text-green-600" />
          <div><div className="font-medium">Connected</div><p className="mt-1 text-muted-foreground">You can close this tab. On any IDEAS notice, click the extension icon and press <b>Save this deal</b>.</p></div>
        </div>
      ) : (
        <>
          <p>This lets the extension send deals and their documents into the dashboard as you. It lasts 90 days and you can revoke it anytime from your profile.</p>
          <div className="mt-4 flex items-center gap-3">
            <Button variant="primary" disabled={busy} onClick={connect}>{busy ? "Connecting…" : "Connect the extension"}</Button>
            {state === "error" && <span className="text-red-600">{err}</span>}
          </div>
        </>
      )}
    </Card>
  );
}
