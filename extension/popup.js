const $ = (id) => document.getElementById(id);
const show = (cls, html) => { const m = $("msg"); m.className = `msg ${cls}`; m.innerHTML = html; };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

async function render() {
  const { token } = await chrome.storage.local.get("token");
  $("connect").hidden = !!token;
  $("send").hidden = !token;
}

$("connectBtn").onclick = () => {
  chrome.tabs.create({ url: `${self.DASHBOARD_ORIGIN}/extension/connect?id=${chrome.runtime.id}` });
  window.close();
};

$("disconnectBtn").onclick = async () => {
  await chrome.storage.local.remove(["token", "user"]);
  show("warn", "Disconnected.");
  render();
};

const MAX_BYTES = 50 * 1024 * 1024;

async function sendDocuments(tabId, token, opportunityId, attachments, progress) {
  let saved = 0, skipped = 0, failed = 0;
  for (const [i, a] of attachments.entries()) {
    progress(`Saving documents… ${i + 1} of ${attachments.length}`);
    const [{ result: f }] = await chrome.scripting.executeScript({
      target: { tabId }, world: "ISOLATED", func: fetchAttachment, args: [a.url, MAX_BYTES],
    });
    if (!f || f.error) { skipped++; continue; }
    const bytes = Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0));
    const form = new FormData();
    form.append("opportunityId", opportunityId);
    form.append("sourceUrl", a.url);
    form.append("file", new Blob([bytes], { type: f.type }), f.name || a.name);
    const res = await fetch(`${self.DASHBOARD_ORIGIN}/api/intake/documents`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: form });
    if (res.ok) saved++;
    else if (res.status === 415 || res.status === 413) skipped++;
    else failed++;
  }
  return { saved, skipped, failed };
}

$("sendBtn").onclick = async () => {
  const btn = $("sendBtn");
  btn.disabled = true;
  btn.textContent = "Sending…";
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const [{ result: page }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["extract.js"] });
    const { token } = await chrome.storage.local.get("token");
    const { attachments, ...dealPage } = page;
    const res = await fetch(`${self.DASHBOARD_ORIGIN}/api/intake`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify(dealPage),
    });
    const body = await res.json().catch(() => ({}));
    if (res.status === 401) {
      await chrome.storage.local.remove("token");
      show("err", "Your connection expired. Click <b>Connect</b> to set it up again.");
      render();
      return;
    }
    if (!res.ok) { show("err", esc(body.error || `Something went wrong (${res.status}). Try again or tell your admin.`)); return; }

    const link = `<a href="${esc(body.url)}" target="_blank">Open it</a>`;
    const head = body.status === "created" ? `✓ Added “${esc(body.title)}”.`
      : body.status === "updated" ? "✓ Already in the dashboard, so it was updated."
      : "Already in the dashboard, nothing changed.";
    let docs = "";
    if ($("docs").checked && attachments?.length) {
      const r = await sendDocuments(tab.id, token, body.id, attachments, (t) => show("warn", `${head}<br>${esc(t)}`));
      docs = `<br>Documents: ${r.saved} saved` + (r.skipped ? `, ${r.skipped} skipped` : "") + (r.failed ? `, ${r.failed} failed` : "") + ".";
    } else if ($("docs").checked) {
      docs = "<br>No documents found on this page.";
    }
    show(body.status === "unchanged" && !docs.includes("saved") ? "warn" : "ok", `${head}${docs} ${link}`);
  } catch (e) {
    show("err", "Couldn't read this page. Make sure you're on an IDEAS opportunity page, then try again.");
  } finally {
    btn.disabled = false;
    btn.textContent = "Send to IDEAS Dashboard";
  }
};

render();
