importScripts("config.js");

// The dashboard's /extension/connect page hands the extension a personal token here.
// Only the dashboard origin can send (externally_connectable + the sender check below).
chrome.runtime.onMessageExternal.addListener((msg, sender, reply) => {
  if (!sender.origin || sender.origin !== self.DASHBOARD_ORIGIN) return;
  if (msg && msg.type === "ideas-connect" && typeof msg.token === "string" && msg.token.startsWith("ideas_pat_")) {
    chrome.storage.local.set({ token: msg.token, user: String(msg.user || "") }).then(() => reply({ ok: true }));
    return true;
  }
});
