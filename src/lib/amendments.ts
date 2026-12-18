import "server-only";
import { db } from "./db";
import { audit } from "./audit";
import { amendmentLabel, parseIdeasId } from "./ideas-id";
import { notifyAdmins, notifyMembers } from "./notify";
import { queueIndex } from "./semantic";

/** Fields an amendment may change. Dates and addresses matter most (Carrie, Jul 20). */
export const AMENDABLE = ["title", "description", "contractingOffice", "estimatedValue", "dueDate", "closeDate", "rfpReleaseDate", "issuedDate", "locationBase", "locationCity", "locationState"] as const;
type Amendable = (typeof AMENDABLE)[number];
export type AmendmentInput = Partial<Record<Amendable, string | number | Date | null>>;

const same = (a: unknown, b: unknown) => {
  if (a instanceof Date || b instanceof Date) return +(a as Date ?? 0) === +(b as Date ?? 0);
  if (a != null && typeof a === "object") a = String(a); // Decimal
  return String(a ?? "") === String(b ?? "");
};
const show = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : v == null ? null : typeof v === "object" ? String(v) : v);

/** Finds the deal an amendment belongs to: same base number. */
export async function findParent(ideasId: string) {
  const { base } = parseIdeasId(ideasId);
  return db.opportunity.findUnique({ where: { ideasId: base } });
}

/**
 * Records an amendment on its parent deal: stores what changed, copies changes onto the parent
 * (unless someone edited that field in the app), and flags a no-bid for another look when the
 * due date moves out (Carrie, Sep 8: a later due date can make one feasible again).
 */
export async function recordAmendment(opts: { parentId: string; ideasId: string; fields: AmendmentInput; userId: string | null; sourceUrl?: string | null; note?: string | null }) {
  const { amendment } = parseIdeasId(opts.ideasId);
  if (!amendment) throw new Error("Not an amendment number");
  const id = opts.ideasId.trim().toUpperCase();
  const existing = await db.amendment.findUnique({ where: { ideasId: id } });
  if (existing) return { status: "unchanged" as const, amendmentId: existing.id, parentId: existing.opportunityId };

  const parent = await db.opportunity.findUniqueOrThrow({ where: { id: opts.parentId }, include: { owners: true } });
  const locked = new Set(parent.lockedFields);
  // An older amendment arriving late must not overwrite what a newer one already set.
  const newer = await db.amendment.findFirst({ where: { opportunityId: parent.id, number: { gt: amendment } }, select: { id: true } });
  const changes: Record<string, { from: unknown; to: unknown; applied: boolean }> = {};
  const update: Record<string, unknown> = {};
  for (const f of AMENDABLE) {
    const next = opts.fields[f];
    if (next == null || next === "") continue;
    const cur = (parent as Record<string, unknown>)[f];
    if (same(cur, next)) continue;
    // Encrypted text is recorded as changed without its contents.
    const secret = f === "description";
    const applied = !newer && !locked.has(f);
    changes[f] = { from: secret ? "(text)" : show(cur), to: secret ? "(text)" : show(next), applied };
    if (applied) update[f] = next;
  }

  const now = new Date();
  const newDue = update.dueDate instanceof Date ? update.dueDate : null;
  const wasNoBid = parent.decision === "NO_BID" || parent.stage === "ARCHIVED";
  const dueMovedOut = newDue && (!parent.dueDate || newDue > parent.dueDate) && newDue >= now;
  const reopen = wasNoBid && dueMovedOut;
  if (reopen) {
    update.needsReReview = true;
    update.reReviewReason = `${amendmentLabel(amendment)} moved the due date to ${newDue!.toISOString().slice(0, 10)}`;
  }

  const created = await db.amendment.create({
    data: { opportunityId: parent.id, ideasId: id, number: amendment, changes: JSON.parse(JSON.stringify(changes)), note: opts.note ?? null, sourceUrl: opts.sourceUrl ?? null, capturedById: opts.userId },
  });
  if (Object.keys(update).length) await db.opportunity.update({ where: { id: parent.id }, data: update });
  else await db.opportunity.update({ where: { id: parent.id }, data: { updatedAt: now } });

  const what = Object.keys(changes).length ? `changed ${Object.keys(changes).join(", ")}` : "no field changes";
  await audit({ actorId: opts.userId, action: "amendment.add", entityType: "Opportunity", entityId: parent.id, summary: `${amendmentLabel(amendment)} (${id}): ${what}` });
  const href = `/opportunities/${parent.id}?tab=amendments`;
  const ownerIds = parent.owners.map((o) => o.teamMemberId);
  if (reopen) {
    await notifyMembers(ownerIds, `${parent.ideasId} was a no-bid, but ${amendmentLabel(amendment).toLowerCase()} moved the due date out. Take another look.`, href);
    await notifyAdmins(`${parent.ideasId}: amendment re-opened a no-bid (due date moved out)`, href);
  } else if (Object.keys(changes).length) {
    await notifyMembers(ownerIds, `${amendmentLabel(amendment)} for ${parent.ideasId}: ${what}`, href, opts.userId ?? undefined);
  }
  if (opts.userId) await queueIndex(parent.id, opts.userId);
  return { status: "amendment" as const, amendmentId: created.id, parentId: parent.id, changes, reopened: Boolean(reopen) };
}
