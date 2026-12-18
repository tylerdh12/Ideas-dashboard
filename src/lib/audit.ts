import "server-only";
import { db } from "./db";

export type FieldChanges = Record<string, { from: unknown; to: unknown }>;

export async function audit(input: {
  actorId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  summary: string;
  changes?: FieldChanges;
}) {
  await db.auditEvent.create({
    data: {
      actorId: input.actorId ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      summary: input.summary,
      changes: input.changes ? JSON.parse(JSON.stringify(input.changes)) : undefined,
    },
  });
}

export function diff<T extends Record<string, unknown>>(before: T, after: Partial<T>): FieldChanges {
  const out: FieldChanges = {};
  for (const [k, v] of Object.entries(after)) {
    const a = before[k];
    const same = a instanceof Date || v instanceof Date ? +(a as Date ?? 0) === +(v as Date ?? 0) : String(a ?? "") === String(v ?? "");
    if (!same) out[k] = { from: a ?? null, to: v ?? null };
  }
  return out;
}
