/**
 * Upload allowlist. The file's real type comes from its first bytes, not from the name or the
 * browser's claimed MIME type, so a renamed .exe or .html can't slip in as a "PDF".
 */
export const ALLOWED: Record<string, { mime: string; magic: "pdf" | "zip" | "ole" | "text" | "png" | "jpg" }> = {
  pdf: { mime: "application/pdf", magic: "pdf" },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", magic: "zip" },
  xlsx: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", magic: "zip" },
  pptx: { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", magic: "zip" },
  zip: { mime: "application/zip", magic: "zip" },
  doc: { mime: "application/msword", magic: "ole" },
  xls: { mime: "application/vnd.ms-excel", magic: "ole" },
  txt: { mime: "text/plain", magic: "text" },
  csv: { mime: "text/csv", magic: "text" },
  png: { mime: "image/png", magic: "png" },
  jpg: { mime: "image/jpeg", magic: "jpg" },
  jpeg: { mime: "image/jpeg", magic: "jpg" },
};

function sniff(b: Uint8Array) {
  const starts = (...sig: number[]) => sig.every((x, i) => b[i] === x);
  if (starts(0x25, 0x50, 0x44, 0x46)) return "pdf";
  if (starts(0x50, 0x4b, 0x03, 0x04)) return "zip";
  if (starts(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1)) return "ole";
  if (starts(0x89, 0x50, 0x4e, 0x47)) return "png";
  if (starts(0xff, 0xd8, 0xff)) return "jpg";
  const head = b.subarray(0, 4096);
  if (head.length && !head.includes(0)) return "text";
  return null;
}

/** Strip paths and control characters, keep a sane length, keep the extension. */
export function cleanFileName(name: string) {
  const base = name.split(/[\\/]/).pop() ?? "file";
  const cleaned = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "_").replace(/^\.+/, "").trim();
  return (cleaned || "file").slice(-180);
}

export function checkFile(name: string, bytes: Uint8Array): { ok: true; ext: string; mime: string } | { ok: false; reason: string } {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  const rule = ALLOWED[ext];
  if (!rule) return { ok: false, reason: `.${ext || "?"} files are not allowed` };
  if (!bytes.length) return { ok: false, reason: "File is empty" };
  const kind = sniff(bytes);
  if (kind !== rule.magic) return { ok: false, reason: `File content does not match .${ext}` };
  return { ok: true, ext, mime: rule.mime };
}
