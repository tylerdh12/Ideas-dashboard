import "server-only";
import { db } from "./db";
import { applyFilters, type Filters } from "./filters";
import { toNum } from "./format";
import { getPipeline } from "./pipeline";
import { resolveStage } from "./stages";

export type Opp = Awaited<ReturnType<typeof loadAllOpportunities>>[number];

export async function loadAllOpportunities() {
  const pipeline = await getPipeline();
  const rows = await db.opportunity.findMany({
    include: {
      agency: true,
      owners: { include: { teamMember: true }, orderBy: { isLead: "desc" } },
      stageChanges: { orderBy: { changedAt: "desc" }, take: 1, select: { changedAt: true } },
      tasks: { where: { status: "OPEN" }, orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }], include: { owner: { select: { id: true, name: true } } } },
    },
    orderBy: [{ dueDate: "asc" }],
  });
  return rows.map((r) => ({
    id: r.id,
    ideasId: r.ideasId,
    tsrNumber: r.tsrNumber,
    title: r.title,
    description: r.description,
    agencyId: r.agencyId,
    agencyName: r.agency?.name ?? null,
    contractingOffice: r.contractingOffice,
    stage: r.stage,
    /** The configured stage the deal is in (label, color, key) */
    pstage: resolveStage(pipeline, r.stage, r.stageKey),
    stageKey: resolveStage(pipeline, r.stage, r.stageKey).key,
    value: toNum(r.estimatedValue),
    dueDate: r.dueDate,
    closeDate: r.closeDate,
    priority: r.priority,
    probability: r.probability,
    ownerRaw: r.ownerRaw,
    source: r.source,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    submittedAt: r.submittedAt,
    decidedAt: r.decidedAt,
    triagedAt: r.triagedAt,
    decision: r.decision,
    scores: [r.scoreCustomer, r.scoreTechnical, r.scoreCompetitive, r.scorePrice, r.scoreCapacity] as (number | null)[],
    outcomeReason: r.outcomeReason,
    awardedTo: r.awardedTo,
    incumbent: r.incumbent,
    setAside: r.setAside,
    contractVehicle: r.contractVehicle,
    owners: r.owners.map((o) => ({ id: o.teamMember.id, name: o.teamMember.name, isLead: o.isLead })),
    decisionAt: r.decisionAt,
    stageSince: r.stageChanges[0]?.changedAt ?? r.createdAt,
    crmOpportunityId: r.crmOpportunityId,
    engagementScriptId: r.engagementScriptId,
    salesAck: r.salesAck,
    sentToSalesAt: r.sentToSalesAt,
    salesAckAt: r.salesAckAt,
    noBidReasons: r.noBidReasons,
    reversedToNoBid: r.reversedToNoBid,
    rfpReleaseDate: r.rfpReleaseDate,
    issuedDate: r.issuedDate,
    internalDueDate: r.internalDueDate,
    legalReviewDate: r.legalReviewDate,
    lpta: r.lpta,
    eInvoicing: r.eInvoicing,
    account: r.account,
    userAgency: r.userAgency,
    locationBase: r.locationBase,
    locationCity: r.locationCity,
    locationState: r.locationState,
    locationNeedsReview: r.locationNeedsReview,
    needsReReview: r.needsReReview,
    containsCui: r.containsCui,
    solicitationPhase: r.solicitationPhase,
    taskAccepted: r.taskAccepted,
    openTasks: r.tasks.map((t) => ({ id: t.id, title: t.title, dueDate: t.dueDate, owner: t.owner })),
  }));
}

export async function loadOpportunities(filters: Filters) {
  const all = await loadAllOpportunities();
  return { all, rows: applyFilters(all, filters) };
}

export async function loadFilterOptions() {
  const [members, agencies, accountRows, lastSync, stages] = await Promise.all([
    db.teamMember.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.agency.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.opportunity.findMany({ where: { account: { not: null } }, distinct: ["account"], select: { account: true }, orderBy: { account: "asc" } }),
    db.syncRun.findFirst({ where: { dryRun: false, finishedAt: { not: null } }, orderBy: { finishedAt: "desc" } }),
    getPipeline(),
  ]);
  return { members, agencies, accounts: accountRows.map((a) => a.account!).filter(Boolean), lastSyncAt: lastSync?.finishedAt ?? null, stages };
}

/** Everything a filtered dashboard page needs, in one call. */
export async function loadPage(searchParams: Promise<Record<string, string | string[] | undefined>>) {
  const { parseFilters } = await import("./filters");
  const filters = parseFilters(await searchParams);
  const [{ all, rows }, options, members] = await Promise.all([
    loadOpportunities(filters),
    loadFilterOptions(),
    db.teamMember.findMany({ where: { active: true }, select: { id: true, name: true, capacity: true } }),
  ]);
  return { filters, all, rows, options, members };
}
