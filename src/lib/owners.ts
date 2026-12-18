
// Works with the plain client (seed) and the extended app client.
type DbLike = {
  teamMember: { findMany(args: { select: { id: true; name: true } }): Promise<{ id: string; name: string }[]> };
  ownerAlias: {
    findMany(): Promise<{ raw: string; teamMemberId: string | null; meansUnassigned: boolean }[]>;
    upsert(args: { where: { raw: string }; create: { raw: string }; update: Record<string, never> }): Promise<unknown>;
  };
};

const PLACEHOLDERS = new Set(["", "tbd", "tba", "n/a", "na", "none", "unassigned", "-", "?"]);

/** "Kevin/Luis D" -> ["Kevin", "Luis D"]; "Army?" -> ["Army?"] */
export function splitOwnerString(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(/\s*(?:\/|,|&|;|\band\b)\s*/i)
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
}

export function isPlaceholder(token: string) {
  return PLACEHOLDERS.has(token.trim().toLowerCase());
}

type Member = { id: string; name: string };

/**
 * Resolve one token to a team member.
 * Order: explicit alias table, exact full name, "First L" initial form, unique first name.
 */
export function matchMember(token: string, members: Member[], aliases: Map<string, string | null>) {
  const t = token.replace(/\?+$/, "").trim().toLowerCase();
  if (aliases.has(token.toLowerCase())) return aliases.get(token.toLowerCase()) ?? null;
  if (aliases.has(t)) return aliases.get(t) ?? null;
  const exact = members.find((m) => m.name.toLowerCase() === t);
  if (exact) return exact.id;
  const [first, second] = t.split(/\s+/);
  const byFirst = members.filter((m) => m.name.toLowerCase().split(/\s+/)[0] === first);
  if (second && second.replace(".", "").length === 1) {
    const init = byFirst.filter((m) => m.name.toLowerCase().split(/\s+/).at(-1)?.startsWith(second[0]));
    if (init.length === 1) return init[0].id;
  }
  if (!second && byFirst.length === 1) return byFirst[0].id;
  return null;
}

export async function resolveOwners(db: DbLike, raw: string | null | undefined) {
  const tokens = splitOwnerString(raw).filter((t) => !isPlaceholder(t));
  if (!tokens.length) return { memberIds: [] as string[], unresolved: [] as string[] };
  const [members, aliasRows] = await Promise.all([
    db.teamMember.findMany({ select: { id: true, name: true } }),
    db.ownerAlias.findMany(),
  ]);
  const aliases = new Map<string, string | null>();
  for (const a of aliasRows) if (a.teamMemberId || a.meansUnassigned) aliases.set(a.raw.toLowerCase(), a.teamMemberId);
  const memberIds: string[] = [];
  const unresolved: string[] = [];
  for (const tok of tokens) {
    const id = matchMember(tok, members, aliases);
    if (id) { if (!memberIds.includes(id)) memberIds.push(id); }
    else if (!aliases.has(tok.toLowerCase())) unresolved.push(tok);
  }
  for (const u of unresolved)
    await db.ownerAlias.upsert({ where: { raw: u }, create: { raw: u }, update: {} });
  return { memberIds, unresolved };
}
