import "server-only";
import { db } from "./db";
import { applyFilters, type Filters } from "./filters";
import { toNum } from "./format";

export type Opp = Awaited<ReturnType<typeof loadAllOpportunities>>[number];

export async function loadAllOpportunities() {
  const rows = await db.opportunity.findMany({
    include: {
      agency: true,
      owners: { include: { teamMember: true }, orderBy: { isLead: "desc" } },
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
  }));
}

export async function loadOpportunities(filters: Filters) {
  const all = await loadAllOpportunities();
  return { all, rows: applyFilters(all, filters) };
}

export async function loadFilterOptions() {
  const [members, agencies, lastSync] = await Promise.all([
    db.teamMember.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.agency.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.syncRun.findFirst({ where: { dryRun: false, finishedAt: { not: null } }, orderBy: { finishedAt: "desc" } }),
  ]);
  return { members, agencies, lastSyncAt: lastSync?.finishedAt ?? null };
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
