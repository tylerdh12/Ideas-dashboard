/**
 * IDEAS solicitation numbers. A base number looks like HC101326RA207; an amendment adds a
 * four-digit suffix, e.g. HC101326RA207-0001. Carrie needs amendments kept with their parent.
 */
export type ParsedIdeasId = { base: string; amendment: number | null };

export function parseIdeasId(raw: string): ParsedIdeasId {
  const id = raw.trim().toUpperCase();
  // Only a clearly separated trailing 4-digit group counts ("-0001", " A0001", "AMD0001").
  // "RA2070001" and four-digit base numbers like "HC101326RA2071" stay base numbers.
  const sep = id.match(/^(.+?)(?:[-_ ](?:A(?:MD|MEND(?:MENT)?)?[-_ ]?)?|AMD)(\d{4})$/);
  if (sep) {
    const n = parseInt(sep[2], 10);
    return { base: sep[1], amendment: n > 0 ? n : null };
  }
  return { base: id, amendment: null };
}

export const amendmentLabel = (n: number) => `Amendment ${String(n).padStart(4, "0")}`;
