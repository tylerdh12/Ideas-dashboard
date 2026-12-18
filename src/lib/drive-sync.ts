import "server-only";
import { db } from "./db";
import { env } from "./env";
import { enqueue, registerJob } from "./jobs";
import { storageFor } from "./storage";
import { extractText } from "./extract-text";
import { workspacesDrive, workspacesToken, WorkspacesError } from "./workspaces";

/**
 * Copies captured documents into the deal's Google Drive folder so people can use Gemini on them.
 * Runs as a background job with the uploader's own Workspaces token; if they haven't connected one,
 * the document stays in the app and the deal page offers "Copy to Drive" to anyone who has.
 */
/** Drive folder name for a deal: "<IDEAS ID> - <title>", without characters Drive dislikes. */
export const folderName = (ideasId: string, title: string) =>
  `${ideasId} - ${title}`.replace(/[\u0000-\u001f/\\]/g, " ").slice(0, 150);

export const driveSyncOn = () => env.DRIVE_SYNC === "workspaces";

export async function queueDriveSync(documentId: string, userId: string) {
  if (!driveSyncOn()) return;
  await enqueue("drive.syncDoc", { documentId, userId }, `drive:${documentId}`);
}

const MAX_DOC_CHARS = 900_000; // stay well under Google Docs' size limit

export async function ensureWorkspacesFolder(opportunityId: string, token: string) {
  const deal = await db.opportunity.findUniqueOrThrow({ where: { id: opportunityId }, select: { ideasId: true, title: true, driveFolderId: true, driveFolderUrl: true } });
  if (deal.driveFolderId) return { id: deal.driveFolderId, url: deal.driveFolderUrl };
  const f = await workspacesDrive.createFolder(token, folderName(deal.ideasId, deal.title), env.GDRIVE_PARENT_FOLDER_ID!);
  await db.opportunity.update({ where: { id: opportunityId }, data: { driveFolderId: f.id, driveFolderUrl: f.url } });
  return f;
}

export async function syncDocument(documentId: string, userId: string) {
  const doc = await db.document.findUnique({ where: { id: documentId }, include: { opportunity: { select: { id: true, ideasId: true, containsCui: true } } } });
  if (!doc || doc.driveFileId) return;
  // CUI never goes to Drive, where Gemini can read it (Tyler, Dec 1).
  if (doc.cui || doc.opportunity.containsCui) {
    await db.document.update({ where: { id: documentId }, data: { driveError: "Marked CUI: not copied to Drive" } });
    return;
  }
  const token = await workspacesToken(userId);
  if (!token) {
    await db.document.update({ where: { id: documentId }, data: { driveError: "Uploader has no Workspaces token. Use Copy to Drive." } });
    return;
  }
  try {
    const folder = await ensureWorkspacesFolder(doc.opportunityId, token);
    const { bytes } = await storageFor(doc.storage).get(doc.storageKey);
    const text = await extractText(bytes, doc.mimeType);
    const link = env.APP_URL ? `${env.APP_URL}/api/documents/${doc.id}` : "(open the deal in the IDEAS Dashboard)";
    const header = [
      `${doc.fileName}`,
      `Solicitation: ${doc.opportunity.ideasId}`,
      `Original file: ${link}`,
      `SHA-256: ${doc.sha256}`,
      "",
      text ? "Extracted text follows. Tables and images are not included; open the original for those." : "No text could be extracted from this file (scanned image or unsupported type). Open the original.",
      "",
    ].join("\n");
    const content = (header + (text ?? "")).slice(0, MAX_DOC_CHARS);
    const created = await workspacesDrive.createDoc(token, doc.fileName.replace(/\.[a-z0-9]+$/i, ""), content, folder.id);
    await db.document.update({ where: { id: documentId }, data: { driveFileId: created.id, driveUrl: created.url, driveSyncedAt: new Date(), driveError: null } });
  } catch (e) {
    const msg = e instanceof WorkspacesError ? e.message : "Drive copy failed";
    await db.document.update({ where: { id: documentId }, data: { driveError: msg } });
    // Auth/connection problems won't fix themselves on retry; anything else is retried by the queue.
    if (!(e instanceof WorkspacesError && [401, 403, 404].includes(e.status))) throw e;
  }
}

registerJob("drive.syncDoc", async (p) => syncDocument(String(p.documentId), String(p.userId)));

/**
 * Takes Drive copies down when documents become CUI, so Gemini in Workspace can no longer read them.
 * Uses the acting user's Workspaces token. Without one, the copy is flagged for manual removal.
 * Returns how many copies could not be removed.
 */
export async function removeDriveCopies(where: { documentId?: string; opportunityId?: string }, userId: string) {
  const docs = await db.document.findMany({
    where: { driveFileId: { not: null }, ...(where.documentId ? { id: where.documentId } : {}), ...(where.opportunityId ? { opportunityId: where.opportunityId } : {}) },
    select: { id: true, driveFileId: true },
  });
  if (!docs.length) return 0;
  const token = await workspacesToken(userId);
  let left = 0;
  for (const d of docs) {
    let ok = false;
    if (token) ok = await workspacesDrive.trash(token, d.driveFileId!).then(() => true, (e) => { console.error("drive trash failed", e); return false; });
    if (ok) await db.document.update({ where: { id: d.id }, data: { driveFileId: null, driveUrl: null, driveError: "Marked CUI: removed from Drive" } });
    else {
      left++;
      await db.document.update({ where: { id: d.id }, data: { driveError: "Marked CUI: Drive copy still exists. Remove it from the deal's Drive folder." } });
    }
  }
  return left;
}
