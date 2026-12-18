import "server-only";
import { env } from "../env";
import type { StorageBackend } from "./types";
import { s3Backend } from "./s3";
import { localBackend } from "./local";
import { postgresBackend } from "./postgres";

export type { StorageBackend, StoredObject } from "./types";

/** Pick the document store from STORAGE_BACKEND. Every backend has the same interface. */
export function storage(): StorageBackend {
  switch (env.STORAGE_BACKEND) {
    case "s3": return s3Backend;
    case "local": return localBackend;
    default: return postgresBackend;
  }
}

/** The backend a stored document actually lives in (it may predate a STORAGE_BACKEND change). */
export function storageFor(kind: "POSTGRES" | "S3" | "LOCAL"): StorageBackend {
  return { POSTGRES: postgresBackend, S3: s3Backend, LOCAL: localBackend }[kind];
}
