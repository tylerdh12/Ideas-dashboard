import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { storageFor } from "@/lib/storage";
import { audit } from "@/lib/audit";

/** Signed-in users only. Drive files open in Drive (Drive enforces its own sharing); other backends stream through the app. */
export async function GET(_req: Request, ctx: RouteContext<"/api/documents/[id]">) {
  const user = await currentUser();
  if (!user) return new NextResponse("Not signed in", { status: 401 });
  const { id } = await ctx.params;
  const d = await db.document.findUnique({ where: { id } });
  if (!d) return new NextResponse("Not found", { status: 404 });
  await audit({ actorId: user.id, action: "document.download", entityType: "Opportunity", entityId: d.opportunityId, summary: `Opened ${d.fileName}` });
  const { bytes } = await storageFor(d.storage).get(d.storageKey);
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "content-type": d.mimeType,
      "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(d.fileName)}`,
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
    },
  });
}
