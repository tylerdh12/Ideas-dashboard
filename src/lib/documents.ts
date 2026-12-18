import "server-only";
import { createHash } from "node:crypto";
import { db } from "./db";
import { env } from "./env";
import { audit } from "./audit";
import { checkFile, cleanFileName } from "./file-check";
import { scanBytes } from "./scan";
import { storage, storageFor } from "./storage";
import { queueDriveSync } from "./drive-sync";
import { workspacesDrive, workspacesToken } from "./workspaces";

export class UploadError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

/**
 * The single path every document takes into the system (extension capture or manual upload):
 * size cap -> type allowlist by content -> malware scan -> de-duplicate by hash -> store -> record -> audit.
 */
export async function ingestDocument(input: { opportunityId: string; fileName: string; bytes: Buffer; sourceUrl?: string | null; userId: string; cui?: boolean }) {
  const max = env.MAX_UPLOAD_MB * 1024 * 1024;
  if (input.bytes.length > max) throw new UploadError(`File is larger than ${env.MAX_UPLOAD_MB} MB`, 413);
  const fileName = cleanFileName(input.fileName);
  const check = checkFile(fileName, input.bytes);
  if (!check.ok) throw new UploadError(check.reason, 415);

  const sha256 = createHash("sha256").update(input.bytes).digest("hex");
  const dup = await db.document.findUnique({ where: { opportunityId_sha256: { opportunityId: input.opportunityId, sha256 } } });
  if (dup) return { document: dup, duplicate: true };

  const scan = await scanBytes(input.bytes);
  if (scan.status === "INFECTED") {
    await audit({ actorId: input.userId, action: "document.blocked", entityType: "Opportunity", entityId: input.opportunityId, summary: `Blocked infected file ${fileName}: ${scan.detail}` });
    throw new UploadError("This file was flagged by the virus scanner and was not saved", 422);
  }
  if (scan.status === "FAILED") throw new UploadError("The virus scanner is unavailable, so the file was not saved. Try again later.", 503);

  const stored = await storage().put({ dealId: input.opportunityId, fileName, mimeType: check.mime, bytes: input.bytes, sha256 });
  const document = await db.document.create({
    data: {
      opportunityId: input.opportunityId, fileName, mimeType: check.mime, sizeBytes: input.bytes.length, sha256,
      storage: stored.kind, storageKey: stored.key, webUrl: stored.webUrl, sourceUrl: input.sourceUrl ?? null,
      scanStatus: scan.status, scanDetail: scan.detail ?? null, uploadedById: input.userId, cui: input.cui ?? false,
    },
  });
  await queueDriveSync(document.id, input.userId);
  await audit({ actorId: input.userId, action: "document.add", entityType: "Opportunity", entityId: input.opportunityId, summary: `Added document ${fileName} (${Math.ceil(input.bytes.length / 1024)} KB)` });
  return { document, duplicate: false };
}

export async function removeDocument(id: string, userId: string) {
  const d = await db.document.findUniqueOrThrow({ where: { id } });
  await storageFor(d.storage).remove(d.storageKey).catch((e) => console.error("storage remove failed", e));
  if (d.driveFileId) {
    const token = await workspacesToken(userId);
    if (token) await workspacesDrive.trash(token, d.driveFileId).catch((e) => console.error("drive trash failed", e));
  }
  await db.document.delete({ where: { id } });
  await audit({ actorId: userId, action: "document.remove", entityType: "Opportunity", entityId: d.opportunityId, summary: `Removed document ${d.fileName}` });
}
