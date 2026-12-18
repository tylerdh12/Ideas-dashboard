import { NextResponse } from "next/server";
import Papa from "papaparse";
import { currentUser } from "@/lib/auth";
import { loadOpportunities } from "@/lib/data";
import { parseFilters } from "@/lib/filters";
import { STAGE_META } from "@/lib/stages";
import { audit } from "@/lib/audit";
import { csvSafe } from "@/lib/csv";

export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return new NextResponse("Not signed in", { status: 401 });
  const filters = parseFilters(Object.fromEntries(new URL(req.url).searchParams));
  const { rows } = await loadOpportunities(filters);
  const data = rows.map((r) => ({
    "IDEAS ID": r.ideasId, Title: r.title, Agency: r.agencyName, Stage: STAGE_META[r.stage].label,
    "Est. value": r.value, "Due date": r.dueDate, Owners: r.owners.map((o) => o.name).join("; "),
    Priority: r.priority, "Win probability": r.probability, Created: r.createdAt,
  }));
  const csv = Papa.unparse(data.map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, csvSafe(v)]))));
  await audit({ actorId: user.id, action: "export.csv", entityType: "Opportunity", summary: `Exported ${rows.length} deals to CSV` });
  return new NextResponse(csv, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="ideas-deals-${new Date().toISOString().slice(0, 10)}.csv"`, "cache-control": "no-store" },
  });
}
