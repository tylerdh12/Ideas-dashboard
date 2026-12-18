import { NextResponse } from "next/server";
import Papa from "papaparse";
import { currentUser } from "@/lib/auth";
import { loadOpportunities } from "@/lib/data";
import { parseFilters } from "@/lib/filters";
import { STAGE_META } from "@/lib/stages";
import { audit } from "@/lib/audit";
import { csvSafe } from "@/lib/csv";
import { labelsOf } from "@/lib/no-bid";
import { getNoBidOptions } from "@/lib/pipeline";

export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return new NextResponse("Not signed in", { status: 401 });
  const filters = parseFilters(Object.fromEntries(new URL(req.url).searchParams));
  const { rows } = await loadOpportunities(filters);
  const labels = labelsOf(await getNoBidOptions());
  const data = rows.map((r) => ({
    "IDEAS ID": r.ideasId, Title: r.title, Agency: r.agencyName, Stage: r.pstage.label, "Stage category": STAGE_META[r.stage].label,
    "Est. value": r.value, "Due date": r.dueDate, Owners: r.owners.map((o) => o.name).join("; "),
    Priority: r.priority, "Win probability": r.probability, Created: r.createdAt,
    "TSR": r.tsrNumber, "Opportunity ID (CRM)": r.crmOpportunityId, "Engagement script ID": r.engagementScriptId,
    Account: r.account, "User agency": r.userAgency, Location: [r.locationBase, r.locationCity, r.locationState].filter(Boolean).join(", "),
    "RFP release": r.rfpReleaseDate, "Internal due": r.internalDueDate, "Legal review": r.legalReviewDate,
    "Sales follow-up": r.salesAck, "Sent to sales": r.sentToSalesAt, "Sales acknowledged": r.salesAckAt,
    "No-bid reasons": r.noBidReasons.map((n) => labels[n] ?? n).join("; "), "Reversed to no-bid": r.reversedToNoBid ? "yes" : "",
    "Awarded to": r.awardedTo, Decided: r.decidedAt, LPTA: r.lpta ? "yes" : "", "E-invoicing": r.eInvoicing ? "yes" : "",
    CUI: r.containsCui ? "yes" : "",
    "Next action": r.openTasks[0] ? `${r.openTasks[0].title}${r.openTasks[0].owner ? ` (${r.openTasks[0].owner.name})` : ""}` : "",
  }));
  const csv = Papa.unparse(data.map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, csvSafe(v)]))));
  await audit({ actorId: user.id, action: "export.csv", entityType: "Opportunity", summary: `Exported ${rows.length} deals to CSV` });
  return new NextResponse(csv, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="ideas-deals-${new Date().toISOString().slice(0, 10)}.csv"`, "cache-control": "no-store" },
  });
}
