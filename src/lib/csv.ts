/** Spreadsheet apps run cells that start with = + - @ (or tab/CR) as formulas; prefix them so they stay text. */
export const csvSafe = (v: unknown) => {
  const s = v == null ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
};
