import "server-only";
import { dbSchema } from "../db-url";
import { randomUUID } from "node:crypto";
import { rawDb, blobCipher } from "../db";
import type { StorageBackend } from "./types";

const CHUNK = 4 * 1024 * 1024; // 4 MB per row keeps memory and WAL spikes small

/** Default backend: original files live in Postgres, each chunk envelope-encrypted (AES-256-GCM). */
export const postgresBackend: StorageBackend = {
  kind: "POSTGRES",
  async put({ bytes }) {
    const key = randomUUID();
    const rows = [];
    for (let i = 0, idx = 0; i < bytes.length || idx === 0; i += CHUNK, idx++) {
      const { keyId, blob } = await blobCipher.encryptBytes(bytes.subarray(i, i + CHUNK));
      rows.push({ storageKey: key, idx, keyId, data: new Uint8Array(blob) });
    }
    await rawDb.$transaction(rows.map((data) => rawDb.documentChunk.create({ data })));
    return { kind: "POSTGRES", key, webUrl: null };
  },
  async get(key) {
    const rows = await rawDb.documentChunk.findMany({ where: { storageKey: key }, orderBy: { idx: "asc" } });
    if (!rows.length) throw new Error("Document bytes not found");
    const parts = await Promise.all(rows.map((r) => blobCipher.decryptBytes(r.keyId, Buffer.from(r.data))));
    return { bytes: Buffer.concat(parts) };
  },
  async remove(key) {
    await rawDb.documentChunk.deleteMany({ where: { storageKey: key } });
  },
};

/** Bytes used by stored documents (ciphertext), for the admin storage readout. */
export async function documentStorageBytes() {
  const r = await rawDb.$queryRawUnsafe<{ n: bigint | null }[]>(`SELECT COALESCE(SUM(octet_length(data)), 0)::bigint AS n FROM "${dbSchema()}"."DocumentChunk"`);
  return Number(r[0]?.n ?? 0);
}
