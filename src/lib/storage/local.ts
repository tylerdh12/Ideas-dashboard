import "server-only";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "../env";
import type { StorageBackend } from "./types";

/** Development only (env.ts refuses it in staging/production). Files are named by hash, never by user input. */
const root = () => path.resolve(env.LOCAL_STORAGE_DIR, env.DB_SCHEMA);
const safe = (key: string) => {
  const p = path.resolve(root(), key);
  if (!p.startsWith(root() + path.sep)) throw new Error("Bad storage key");
  return p;
};

export const localBackend: StorageBackend = {
  kind: "LOCAL",
  async put({ dealId, bytes, sha256 }) {
    if (!/^[a-z0-9]+$/i.test(dealId)) throw new Error("Bad deal id");
    const key = `${dealId}/${sha256}`;
    await mkdir(path.dirname(safe(key)), { recursive: true });
    await writeFile(safe(key), bytes, { mode: 0o600 });
    return { kind: "LOCAL", key, webUrl: null };
  },
  async get(key) {
    return { bytes: await readFile(safe(key)) };
  },
  async remove(key) {
    await rm(safe(key), { force: true });
  },
};
