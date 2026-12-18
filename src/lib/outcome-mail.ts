/**
 * Reads an award / no-bid notice (subject + text) and says what it probably means. Pure, so it can
 * be tested. A person always confirms before anything changes on a deal (engineering team, Dec 7).
 */
export const IDEAS_ID_RE = /\b([A-Z]{2}[0-9A-Z]{4}\d{2}[A-Z]{1,2}\d{3,4}(?:-\d{4})?)\b/;

export type OutcomeGuess = { ideasId: string | null; result: "WON" | "LOST" | "NO_BID" | "CANCELLED" | "AWARD_UNKNOWN" | null; awardedTo: string | null };

export function classifyOutcome(subject: string, text: string, ourNames: string[] = []): OutcomeGuess {
  const all = `${subject}\n${text}`;
  const ideasId = all.toUpperCase().match(IDEAS_ID_RE)?.[1] ?? null;
  const t = all.toLowerCase();
  const awardedTo = all.match(/award(?:ed)?\s+to[:\s]+([A-Z][\w&.,' -]{2,80}?)(?:[.,;\n]|\s+(?:for|in|on|under)\b|$)/i)?.[1]?.trim() ?? null;
  let result: OutcomeGuess["result"] = null;
  if (/\bcancel+ed\b|\bcancellation\b/.test(t)) result = "CANCELLED";
  else if (/no[- ]bid|declin(e|ed) to (bid|respond)/.test(t)) result = "NO_BID";
  else if (/not (been )?selected|unsuccessful|not (been )?awarded|we regret/.test(t)) result = "LOST";
  else if (awardedTo) {
    const ours = ourNames.map((n) => n.trim().toLowerCase()).filter(Boolean);
    result = ours.length ? (ours.some((n) => awardedTo.toLowerCase().includes(n)) ? "WON" : "LOST") : "AWARD_UNKNOWN";
  } else if (/\bselected for award\b|\bcongratulations\b|\bnotice of award\b/.test(t)) result = "AWARD_UNKNOWN";
  return { ideasId, result, awardedTo };
}

/**
 * Splits a Gmail query into one-day windows when the whole range hits the search cap, so no notice is
 * missed on a busy fortnight. The query's newer_than:Nd sets the range (14 days if absent).
 */
export function dayWindows(query: string, now = new Date()) {
  const m = query.match(/\bnewer_than:(\d+)d\b/);
  const days = m ? Number(m[1]) : 14;
  const rest = query.replace(/\bnewer_than:\d+[dmy]\b/g, "").replace(/\s+/g, " ").trim();
  const fmt = (d: Date) => `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${String(d.getUTCDate()).padStart(2, "0")}`;
  const out: string[] = [];
  for (let i = 0; i <= days; i++) {
    const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
    const to = new Date(+from + 86_400_000);
    out.push(`after:${fmt(from)} before:${fmt(to)} ${rest}`.trim());
  }
  return out;
}
