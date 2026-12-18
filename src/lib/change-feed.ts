import type { PrismaClient } from "@/generated/prisma/client";

/**
 * Every write that changes what a deal looks like queues a sheet-mirror job for that deal.
 * Hooked into the Prisma client so no code path (UI, import, extension, API) can forget it.
 * Bulk writes without ids queue one full reconcile instead.
 */
const WATCHED: Record<string, "id" | "opportunityId"> = {
  Opportunity: "id", OpportunityOwner: "opportunityId", StageChange: "opportunityId", Document: "opportunityId",
};
const SINGLE = new Set(["create", "update", "upsert", "delete"]);
const BULK = new Set(["createMany", "createManyAndReturn", "updateMany", "updateManyAndReturn", "deleteMany"]);

export function withChangeFeed<T>(base: PrismaClient, client: T): T {
  if (!process.env.SHEET_MIRROR_ID) return client;
  const queue = async (kind: "sheet.upsert" | "sheet.reconcile", dedupeKey: string, payload: object, delayMs: number) => {
    const exists = await base.job.findFirst({ where: { dedupeKey, status: "QUEUED" }, select: { id: true } });
    if (!exists) await base.job.create({ data: { kind, dedupeKey, payload, runAfter: new Date(Date.now() + delayMs) } });
  };
  return (client as unknown as PrismaClient).$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const key = WATCHED[model];
          if (!key) return query(args);
          // Deletes: capture the id before the row disappears.
          const where = (args as { where?: Record<string, unknown> }).where;
          const result = await query(args);
          try {
            if (SINGLE.has(operation)) {
              const id = (result as Record<string, unknown> | null)?.[key] ?? where?.[key] ?? where?.id;
              if (typeof id === "string") await queue("sheet.upsert", `sheet:${id}`, { opportunityId: id }, 3_000);
            } else if (BULK.has(operation)) {
              await queue("sheet.reconcile", "sheet:reconcile", {}, 30_000);
            }
          } catch (e) {
            console.error("change feed: could not queue sheet job", e); // never fail the user's write over the mirror
          }
          return result;
        },
      },
    },
  }) as unknown as T;
}
