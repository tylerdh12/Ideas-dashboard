import "server-only";
import { db } from "./db";
import { env } from "./env";
import { resolveStage } from "./stages";
import { getPipeline } from "./pipeline";
import { registerJob } from "./jobs";
import { workspacesSheets, workspacesToken } from "./workspaces";
import { csvSafe } from "./csv";

/**
 * One-way live mirror: database -> Google Sheet. The database is the source of truth; the sheet
 * is output only for people who
 * want to work in Sheets or Gemini. Encrypted fields (descriptions, notes, strategy, outcome
 * reasons, contacts) are never written to the sheet.
 */
const TAB = "Deals";
const HEADERS = [
  "Record ID", "IDEAS ID", "TSR #", "Title", "Agency", "Contracting office", "Stage", "Bid decision", "Priority",
  "Est. value", "Win probability %", "Response due", "Expected award", "Lead owner", "Owners", "Set-aside",
  "Contract vehicle", "Go/no-go score (of 25)", "Awarded to", "Award value", "Source", "Created", "Updated",
  "Triaged", "Documents", "Drive folder", "Open in app",
] as const;

export const mirrorEnabled = () => Boolean(env.SHEET_MIRROR_ID);

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
const num = (v: unknown) => (v == null ? "" : Number(v));

async function rowFor(id: string): Promise<(string | number)[] | null> {
  const o = await db.opportunity.findUnique({
    where: { id },
    include: { agency: true, owners: { include: { teamMember: true } }, _count: { select: { documents: true } } },
  });
  if (!o) return null;
  const lead = o.owners.find((x) => x.isLead)?.teamMember.name ?? "";
  const scores = [o.scoreCustomer, o.scoreTechnical, o.scoreCompetitive, o.scorePrice, o.scoreCapacity];
  const scored = scores.every((s) => s != null) ? scores.reduce((a, b) => a! + b!, 0)! : "";
  const row: (string | number)[] = [
    // CUI deals: keep the row so counts match, but leave the title out of Google Sheets.
    o.id, o.ideasId, o.tsrNumber ?? "", o.containsCui ? "(marked CUI: open in the app)" : o.title, o.agency?.name ?? "", o.contractingOffice ?? "", resolveStage(await getPipeline(), o.stage, o.stageKey).label,
    o.decision === "UNDECIDED" ? "" : o.decision === "PURSUE" ? "Pursue" : "No bid", o.priority ?? "",
    num(o.estimatedValue), num(o.probability), day(o.dueDate), day(o.closeDate), lead, o.owners.map((x) => x.teamMember.name).join(", "),
    o.setAside ?? "", o.contractVehicle ?? "", scored, o.awardedTo ?? "", num(o.awardValue), o.source, day(o.createdAt),
    o.updatedAt.toISOString(), o.triagedAt ? "Yes" : "No", o._count.documents, o.driveFolderUrl ?? "",
    env.APP_URL ? `${env.APP_URL}/opportunities/${o.id}` : "",
  ];
  // Text from the portal or users could start with "=" and run as a formula in Sheets.
  return row.map((v) => (typeof v === "string" ? csvSafe(v) : v));
}

/** The few operations the mirror needs, kept small so another backend could be added later. */
type SheetOps = {
  ensureTab(): Promise<void>;
  readIds(): Promise<string[]>;
  write(startRow: number, rows: (string | number)[][]): Promise<void>;
  append(rows: (string | number)[][]): Promise<void>;
};

async function workspacesOps(): Promise<SheetOps> {
  const owner = await db.user.findUnique({ where: { email: env.SHEET_MIRROR_OWNER!.toLowerCase() }, select: { id: true } });
  const token = owner ? await workspacesToken(owner.id) : null;
  if (!token) throw new Error(`Sheet mirror owner ${env.SHEET_MIRROR_OWNER} has no Workspaces token saved (Profile → Integrations)`);
  const id = env.SHEET_MIRROR_ID!;
  return {
    async ensureTab() {
      const info = await workspacesSheets.info(token, id);
      if (!JSON.stringify(info).includes(`"${TAB}"`)) await workspacesSheets.addTab(token, id, TAB);
      await workspacesSheets.update(token, id, `${TAB}!A1`, [HEADERS as unknown as string[]]);
    },
    readIds: async () => (await workspacesSheets.read(token, id, `${TAB}!A2:A`)).map((r) => String(r[0] ?? "")),
    write: (startRow, rows) => workspacesSheets.update(token, id, `${TAB}!A${startRow}`, rows),
    append: (rows) => workspacesSheets.append(token, id, `${TAB}!A1`, rows),
  };
}

let ensuredAt = 0;
async function ops() {
  const o = await workspacesOps();
  if (Date.now() - ensuredAt > 60 * 60_000) { await o.ensureTab(); ensuredAt = Date.now(); }
  return o;
}

const blankRow = () => HEADERS.map(() => "");

/** Update, add or blank out the one row for a deal. Values are written raw, never parsed as formulas. */
export async function upsertRow(opportunityId: string) {
  if (!mirrorEnabled()) return;
  const o = await ops();
  const ids = await o.readIds();
  const idx = ids.indexOf(opportunityId);
  const row = await rowFor(opportunityId);
  if (!row) {
    if (idx >= 0) await o.write(idx + 2, [blankRow()]); // deleted deal: blank its row; the nightly reconcile compacts
    return;
  }
  if (idx >= 0) await o.write(idx + 2, [row]);
  else await o.append([row]);
}

/** Full rewrite: fixes any drift (manual edits, missed jobs, blank rows). Runs nightly and after bulk imports. */
export async function reconcile() {
  if (!mirrorEnabled()) return;
  const o = await ops();
  const existing = (await o.readIds()).length;
  const ids = await db.opportunity.findMany({ select: { id: true }, orderBy: { createdAt: "asc" } });
  const rows: (string | number)[][] = [];
  for (const { id } of ids) {
    const r = await rowFor(id);
    if (r) rows.push(r);
  }
  while (rows.length < existing) rows.push(blankRow()); // overwrite leftovers instead of needing a "clear" call
  for (let i = 0; i < rows.length; i += 500) await o.write(i + 2, rows.slice(i, i + 500));
}

registerJob("sheet.upsert", async (p) => upsertRow(String(p.opportunityId)));
registerJob("sheet.reconcile", async () => reconcile());
