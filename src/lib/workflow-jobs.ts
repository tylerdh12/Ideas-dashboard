import "server-only";
import { db } from "./db";
import { env } from "./env";
import { audit } from "./audit";
import { enqueue, registerJob } from "./jobs";
import { notifyAdmins } from "./notify";
import { classifyOutcome, dayWindows } from "./outcome-mail";
import { readCounter, bumpCounter } from "./settings";
import { ensureWorkspacesFolder } from "./drive-sync";
import { workspacesDrive, workspacesGmail, workspacesToken } from "./workspaces";

/** New-notice email (Kirk, Oct 27). Opt-in per person; sent from their own Gmail to their own address. */
export async function sendNewNoticeEmails(opportunityId: string) {
  const d = await db.opportunity.findUnique({ where: { id: opportunityId }, include: { agency: true } });
  if (!d) return { sent: 0 };
  const users = await db.user.findMany({ where: { active: true, newNoticeEmail: true } });
  let sent = 0;
  for (const u of users) {
    const token = await workspacesToken(u.id);
    if (!token) continue;
    const link = env.APP_URL ? `\n${env.APP_URL}/opportunities/${d.id}` : "";
    const body = [
      `A new IDEAS notice came in.`,
      ``,
      `${d.ideasId}: ${d.title}`,
      `Agency: ${d.agency?.name ?? "not given"}`,
      `Proposal due: ${d.dueDate ? d.dueDate.toISOString().slice(0, 10) : "not given"}${link}`,
      ``,
      `You get this because you turned on new-notice emails in your dashboard profile.`,
    ].join("\n");
    try {
      await workspacesGmail.send(token, u.email, `New IDEAS notice: ${d.ideasId}`, body);
      sent++;
    } catch (e) {
      console.error("new-notice email failed", u.id, (e as Error).message);
    }
  }
  return { sent };
}

/** Folder layout for a bid, like the SharePoint one (Carrie, Jul 20). */
export const BID_FOLDERS = ["1 - Solicitation", "2 - Author workspace", "3 - Pricing", "4 - Final submission"] as const;

/** When a deal turns to Pursue: create the bid folders in its Drive folder and copy in the templates. Runs once per deal. */
export async function createBidFolders(opportunityId: string, userId: string) {
  const key = `bidFolders:${opportunityId}`;
  if (await readCounter(key)) return { skipped: "already created" };
  const deal = await db.opportunity.findUnique({ where: { id: opportunityId }, select: { ideasId: true, containsCui: true } });
  if (!deal) return { skipped: "deal gone" };
  const token = await workspacesToken(userId);
  if (!token || !env.GDRIVE_PARENT_FOLDER_ID) return { skipped: "Workspaces not connected" };
  const root = await ensureWorkspacesFolder(opportunityId, token);
  const made: Record<string, string> = {};
  for (const name of BID_FOLDERS) made[name] = (await workspacesDrive.createFolder(token, name, root.id)).id;
  const templates = env.BID_TEMPLATE_FILE_IDS.split(",").map((s) => s.trim()).filter(Boolean);
  for (const t of templates) {
    try { await workspacesDrive.copy(token, t, `${deal.ideasId} - template`, made["2 - Author workspace"]); }
    catch (e) { console.error("template copy failed", t, (e as Error).message); }
  }
  await bumpCounter(key);
  await audit({ actorId: userId, action: "drive.bidFolders", entityType: "Opportunity", entityId: opportunityId, summary: `Created bid folders${templates.length ? ` and copied ${templates.length} template(s)` : ""}` });
  return { created: BID_FOLDERS.length, templates: templates.length };
}

export async function queueBidFolders(opportunityId: string, userId: string) {
  if (!env.WORKSPACES_ACTIONS_URL || !env.GDRIVE_PARENT_FOLDER_ID) return;
  await enqueue("drive.bidFolders", { opportunityId, userId }, `bidfolders:${opportunityId}`);
}

const GMAIL_PAGE = 100; // the Workspaces search returns at most this many, with no paging

async function searchAll(token: string, query: string) {
  const first = await workspacesGmail.search(token, query, GMAIL_PAGE);
  if (first.length < GMAIL_PAGE) return first;
  const seen = new Map(first.map((m) => [m.id, m]));
  for (const q of dayWindows(query)) {
    const day = await workspacesGmail.search(token, q, GMAIL_PAGE);
    if (day.length >= GMAIL_PAGE) console.warn(`outcome scan: ${q.slice(0, 40)} hit the ${GMAIL_PAGE}-message cap; some notices may be missed`);
    for (const m of day) seen.set(m.id, m);
  }
  return [...seen.values()];
}

/**
 * Win/loss capture from email (engineering team, Dec 7). Reads the outcomes mailbox, matches notices to
 * deals by IDEAS number, and queues suggestions for an admin to apply. Nothing changes on its own.
 */
export async function scanOutcomeMailbox() {
  if (!env.OUTCOME_MAILBOX_OWNER) return { skipped: "OUTCOME_MAILBOX_OWNER not set" };
  const owner = await db.user.findUnique({ where: { email: env.OUTCOME_MAILBOX_OWNER.toLowerCase() } });
  const token = owner ? await workspacesToken(owner.id) : null;
  if (!token) return { skipped: "mailbox owner has no Workspaces token" };
  const ours = env.OUR_COMPANY_NAMES.split(",");
  const found = await searchAll(token, env.OUTCOME_MAIL_QUERY);
  let added = 0;
  for (const m of found) {
    if (await db.outcomeSuggestion.findUnique({ where: { messageId: m.id }, select: { id: true } })) continue;
    const full = m.snippet.length > 200 ? m : await workspacesGmail.message(token, m.id).catch(() => m);
    const g = classifyOutcome(full.subject, full.snippet, ours);
    if (!g.ideasId || !g.result) continue;
    const base = g.ideasId.replace(/-\d{4}$/, "");
    const deal = await db.opportunity.findUnique({ where: { ideasId: base }, select: { id: true } });
    const when = full.date ? new Date(full.date) : null;
    await db.outcomeSuggestion.create({
      data: { messageId: m.id, ideasId: g.ideasId, opportunityId: deal?.id ?? null, result: g.result, awardedTo: g.awardedTo, subject: full.subject.slice(0, 300), receivedAt: when && !isNaN(+when) ? when : null },
    });
    added++;
  }
  if (added) await notifyAdmins(`${added} outcome notice${added === 1 ? "" : "s"} found in the outcomes mailbox. Review and apply them.`, "/admin/outcomes");
  return { scanned: found.length, added };
}

registerJob("notify.newNotice", async (p) => { await sendNewNoticeEmails(String(p.id)); });
registerJob("drive.bidFolders", async (p) => { await createBidFolders(String(p.opportunityId), String(p.userId)); });
registerJob("outcomes.scan", async () => { await scanOutcomeMailbox(); });
