import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { databaseUrl, dbSchema } from "./db-url";
import { makeCipher, withFieldEncryption } from "./field-encryption";
import { withChangeFeed } from "./change-feed";

function create() {
  const url = new URL(databaseUrl());
  url.searchParams.delete("schema"); // node-postgres doesn't understand it; the adapter option below does
  const base = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.toString() }, { schema: dbSchema() }) });
  return { base, client: withChangeFeed(base, withFieldEncryption(base)), cipher: makeCipher(base) };
}

type Holder = ReturnType<typeof create>;
const g = globalThis as unknown as { prismaHolder?: Holder };
const holder = g.prismaHolder ?? create();
if (process.env.NODE_ENV !== "production") g.prismaHolder = holder;

/** The app's client: sensitive fields encrypted/decrypted transparently, sheet mirror hooked in. */
export const db = holder.client;
/** Raw client for binary document chunks (they are encrypted explicitly with `blobCipher`). */
export const rawDb = holder.base;
export const blobCipher = holder.cipher;
