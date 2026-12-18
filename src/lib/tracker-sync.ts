import "server-only";
import Papa from "papaparse";
import { env } from "./env";
import { importRows, type RawRow } from "./import";

export const MAX_CSV_BYTES = 5 * 1024 * 1024;

export function parseCsv(text: string): RawRow[] {
  const out = Papa.parse<RawRow>(text.replace(/^\uFEFF/, ""), { header: true, skipEmptyLines: "greedy", transformHeader: (h) => h.trim() });
  return out.data.slice(0, 20_000);
}

/** Pulls the tracker's published CSV (SHEETS_CSV_URL, set by an admin) and applies it. */
export async function syncFromTracker(actorId: string | null, dryRun = false) {
  if (!env.SHEETS_CSV_URL) throw new Error("No tracker CSV link is configured (SHEETS_CSV_URL)");
  const url = new URL(env.SHEETS_CSV_URL);
  if (url.protocol !== "https:") throw new Error("Tracker link must be https");
  const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(30_000), cache: "no-store" });
  if (!res.ok) throw new Error(`Tracker download failed (${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_CSV_BYTES) throw new Error("Tracker file is larger than 5 MB");
  const rows = parseCsv(buf.toString("utf8"));
  return importRows(rows, { dryRun, source: "TRACKER", actorId, sourceLabel: "Tracker sheet" });
}
