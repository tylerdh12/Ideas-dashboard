// Injected with chrome.scripting.executeScript({ func }) — downloads one attachment using the
// user's own signed-in IDEAS session, in the page, and hands the bytes back to the popup.
// eslint-disable-next-line no-unused-vars
async function fetchAttachment(url, maxBytes) {
  try {
    const u = new URL(url, location.href);
    if (u.origin !== location.origin) return { error: "Skipped: not on the IDEAS site" };
    const res = await fetch(u.href, { credentials: "include" });
    if (!res.ok) return { error: `Download failed (${res.status})` };
    const len = Number(res.headers.get("content-length") || 0);
    if (len > maxBytes) return { error: "Too large" };
    const buf = await res.arrayBuffer();
    if (buf.byteLength > maxBytes) return { error: "Too large" };
    if ((res.headers.get("content-type") || "").includes("text/html")) return { error: "Not a document" };
    const cd = res.headers.get("content-disposition") || "";
    const m = cd.match(/filename\*=UTF-8''([^;]+)|filename="?([^";]+)"?/i);
    const name = m ? decodeURIComponent(m[1] || m[2]) : decodeURIComponent(u.pathname.split("/").pop() || "document");
    let bin = "";
    const bytes = new Uint8Array(buf);
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return { name, type: res.headers.get("content-type") || "application/octet-stream", b64: btoa(bin) };
  } catch (e) {
    return { error: "Download failed" };
  }
}
