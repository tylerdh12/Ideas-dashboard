import "server-only";
import { getAlertRules } from "./settings";
import { db } from "./db";
import { env } from "./env";
import { loadAllOpportunities } from "./data";
import { coverageByOwner } from "./metrics";
import { buildAlerts } from "./alerts";
import { workspacesGmail, workspacesToken } from "./workspaces";

/**
 * Daily alert digest. Opt-in per user (Profile), sent from the user's own Gmail through Workspaces to
 * their own address only, so nothing is mailed to anyone who didn't ask for it. Deal titles and
 * deadlines only; no notes, strategy or other encrypted fields go into email.
 */
export async function sendDigests() {
  const users = await db.user.findMany({ where: { active: true, digestOptIn: true } });
  if (!users.length) return { sent: 0, skipped: 0 };
  const rows = await loadAllOpportunities();
  const members = await db.teamMember.findMany({ where: { active: true }, select: { id: true, name: true, capacity: true } });
  const all = buildAlerts(rows, coverageByOwner(rows, members), new Date(), await getAlertRules());
  let sent = 0, skipped = 0;
  for (const u of users) {
    const token = await workspacesToken(u.id);
    if (!token) { skipped++; continue; }
    const mine = u.teamMemberId ? new Set(rows.filter((r) => r.owners.some((o) => o.id === u.teamMemberId)).map((r) => r.id)) : null;
    const notes = await db.notification.findMany({ where: { userId: u.id, readAt: null, createdAt: { gte: new Date(Date.now() - 86_400_000) } }, orderBy: { createdAt: "desc" }, take: 10 });
    const list = [
      ...notes.map((n) => ({ key: n.id, severity: "info" as const, text: n.text, href: n.href ?? "/notifications" })),
      ...all.filter((a) => !a.dealId || !mine || mine.has(a.dealId)),
    ].slice(0, 25);
    if (!list.length) { skipped++; continue; }
    const base = env.APP_URL ?? "";
    const body = [
      `IDEAS Dashboard: ${list.length} thing${list.length === 1 ? "" : "s"} need attention`,
      "",
      ...list.map((a) => `• ${a.text}${base ? `\n  ${base}${a.href}` : ""}`),
      "",
      "You get this because you turned on the daily digest in your dashboard profile. Turn it off there anytime.",
    ].join("\n");
    try {
      await workspacesGmail.send(token, u.email, `IDEAS: ${list.filter((a) => a.severity === "danger").length} urgent, ${list.length} total`, body);
      sent++;
    } catch (e) {
      console.error("digest send failed", u.id, e);
      skipped++;
    }
  }
  return { sent, skipped };
}
