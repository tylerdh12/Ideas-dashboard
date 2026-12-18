// Runs in the IDEAS page only when the user clicks "Send". Reads what's on screen; changes nothing.
(() => {
  const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
  const fields = {};
  const add = (k, v) => {
    k = clean(k).replace(/[:*]+$/, "");
    v = clean(v);
    if (k && v && k.length < 80 && v.length < 5000 && !(k in fields)) fields[k] = v;
  };
  // label/value pairs in definition lists, two-column tables, and labelled form fields
  document.querySelectorAll("dl").forEach((dl) => dl.querySelectorAll("dt").forEach((dt) => add(dt.textContent, dt.nextElementSibling?.textContent)));
  document.querySelectorAll("tr").forEach((tr) => {
    const c = tr.querySelectorAll("th,td");
    if (c.length === 2) add(c[0].textContent, c[1].textContent);
    if (c.length === 4) { add(c[0].textContent, c[1].textContent); add(c[2].textContent, c[3].textContent); }
  });
  document.querySelectorAll("label[for]").forEach((l) => {
    const el = document.getElementById(l.getAttribute("for"));
    if (el) add(l.textContent, el.value ?? el.textContent);
  });

  // Attachment links: same site only, and only ones that look like documents.
  const DOC = /\.(pdf|docx?|xlsx?|pptx|zip|txt|csv)(\?|#|$)/i;
  const HINT = /(download|attachment|document|file)/i;
  const seen = new Set();
  const attachments = [];
  document.querySelectorAll("a[href]").forEach((a) => {
    let u;
    try { u = new URL(a.getAttribute("href"), location.href); } catch { return; }
    if (u.origin !== location.origin || seen.has(u.href)) return;
    const name = clean(a.textContent) || decodeURIComponent(u.pathname.split("/").pop() || "");
    if (!DOC.test(u.pathname) && !DOC.test(name) && !HINT.test(u.pathname + u.search)) return;
    if (/^javascript:/i.test(u.href)) return;
    seen.add(u.href);
    attachments.push({ url: u.href, name: name.slice(0, 180) });
  });

  const text = clean(document.body.innerText).slice(0, 60000);
  return { url: location.href, title: document.title, fields, text, attachments: attachments.slice(0, 40) };
})();
