import { z } from "zod";
import { authenticateToken } from "@/lib/tokens";
import { rateLimit } from "@/lib/rate-limit";
import { json } from "@/lib/api";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { ingestDocument, UploadError } from "@/lib/documents";
import { queueIndex } from "@/lib/semantic";

const Fields = z.object({ opportunityId: z.string().min(10).max(40), sourceUrl: z.string().url().max(2000).optional() });

/** The extension uploads each attachment it downloaded from the IDEAS page here. */
export async function POST(req: Request) {
  const user = await authenticateToken(req.headers.get("authorization"), "intake:write");
  if (!user) return json({ error: "Not connected" }, 401);
  if (!rateLimit(`docs:${user.id}`, 120, 60_000)) return json({ error: "Too many uploads. Wait a minute." }, 429);
  const max = env.MAX_UPLOAD_MB * 1024 * 1024 + 64 * 1024;
  if (Number(req.headers.get("content-length") ?? 0) > max) return json({ error: `File is larger than ${env.MAX_UPLOAD_MB} MB` }, 413);

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  const fields = Fields.safeParse({ opportunityId: form?.get("opportunityId"), sourceUrl: form?.get("sourceUrl") || undefined });
  if (!form || !(file instanceof File) || !fields.success) return json({ error: "Bad request" }, 400);
  const deal = await db.opportunity.findUnique({ where: { id: fields.data.opportunityId }, select: { id: true } });
  if (!deal) return json({ error: "Deal not found" }, 404);

  try {
    const r = await ingestDocument({ opportunityId: deal.id, fileName: file.name, bytes: Buffer.from(await file.arrayBuffer()), sourceUrl: fields.data.sourceUrl, userId: user.id });
    if (!r.duplicate) await queueIndex(deal.id, user.id);
    return json({ status: r.duplicate ? "duplicate" : "saved", id: r.document.id, fileName: r.document.fileName });
  } catch (e) {
    if (e instanceof UploadError) return json({ error: e.message }, e.status);
    console.error("document upload failed", e);
    return json({ error: "Upload failed" }, 500);
  }
}
