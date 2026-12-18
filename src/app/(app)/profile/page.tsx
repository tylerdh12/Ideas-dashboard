import Link from "next/link";
import { Card, CardHeader, LinkButton, PageHeader } from "@/components/ui";
import { AiSettingsForm, DigestToggle, NewNoticeToggle, RevokeToken, TeamLink, TokenCreator, WorkspacesForm } from "@/components/profile/forms";
import { aiEnabled, orgDefaultAvailable } from "@/lib/ai";
import { allowedProviders, embedModelAllowed, modelAllowed, WORKSPACES_EMBED_MODELS, WORKSPACES_TEXT_MODELS } from "@/lib/ai/policy";
import { can, requirePageRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { date, dateTime } from "@/lib/format";

export const metadata = { title: "Profile" };

export default async function Profile() {
  const user = await requirePageRole("VIEWER");
  const [ai, ws, tokens, members, me] = await Promise.all([
    db.aiSettings.findUnique({ where: { userId: user.id }, select: { provider: true, baseUrl: true, model: true, fastModel: true, apiKeyLast4: true, embedKeyLast4: true, embedModel: true, verifiedAt: true } }),
    db.userIntegration.findUnique({ where: { userId_kind: { userId: user.id, kind: "WORKSPACES_DRIVE" } }, select: { tokenLast4: true } }),
    db.apiToken.findMany({ where: { userId: user.id, revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" } }),
    db.teamMember.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.user.findUniqueOrThrow({ where: { id: user.id }, select: { digestOptIn: true, newNoticeEmail: true, teamMemberId: true } }),
  ]);
  const editor = can(user.role, "EDITOR");
  const policy = {
    providers: allowedProviders(), gateway: !!env.WORKSPACES_LLM_URL && allowedProviders().includes("workspaces"),
    textModels: WORKSPACES_TEXT_MODELS.filter(modelAllowed), embedModels: WORKSPACES_EMBED_MODELS.filter(embedModelAllowed),
  };
  return (
    <>
      <PageHeader title="Your profile" description={`${user.name ?? user.email} · ${user.role.toLowerCase()}`} />
      <div className="space-y-4">
        <Card>
          <CardHeader title="Me on the team" />
          <TeamLink members={members} current={me.teamMemberId} />
        </Card>

        {aiEnabled && (
          <Card>
            <CardHeader title="AI model and keys" description={`Your own keys for the approved models. Nobody else can use your keys.${orgDefaultAvailable ? " If you leave this empty, the organization default is used." : ""}`} />
            <AiSettingsForm policy={policy} current={ai ? { provider: ai.provider, baseUrl: ai.baseUrl, model: ai.model, fastModel: ai.fastModel, keyLast4: ai.apiKeyLast4, embedLast4: ai.embedKeyLast4, embedModel: ai.embedModel, verifiedAt: ai.verifiedAt ? dateTime(ai.verifiedAt) : null } : null} />
          </Card>
        )}

        <Card>
          <CardHeader title="Google Workspace" description="Lets the app save deal files to Drive, add deadlines to your calendar, build Slides reports and read Gemini meeting notes, as you." />
          <WorkspacesForm connected={!!ws} last4={ws?.tokenLast4 ?? null} available={!!env.WORKSPACES_ACTIONS_URL} />
          <CardHeader title="Daily digest" />
          <DigestToggle on={me.digestOptIn} canSend={!!ws && !!me.teamMemberId} />
          <NewNoticeToggle on={me.newNoticeEmail} canSend={!!ws} />
        </Card>

        {editor && (
          <Card>
            <CardHeader title="Chrome extension" description="Save deals from IDEAS with one click while you're signed in there."
              action={<LinkButton href="/extension/connect" variant="primary">Set up the extension</LinkButton>} />
            <CardHeader title="Access tokens" description="For the extension or scripts that send deals in. Each lasts a set time and can be revoked here." />
            <TokenCreator />
            <ul className="px-5 pb-5 text-sm">
              {tokens.map((t) => (
                <li key={t.id} className="flex items-center justify-between border-t border-border py-2">
                  <span><span className="font-medium">{t.name}</span> <code className="text-xs text-muted-foreground">{t.prefix}…</code></span>
                  <span className="flex items-center gap-3 text-xs text-muted-foreground">
                    {t.lastUsedAt ? `used ${dateTime(t.lastUsedAt)}` : "never used"} · expires {date(t.expiresAt)}
                    <RevokeToken id={t.id} />
                  </span>
                </li>
              ))}
              {!tokens.length && <li className="text-muted-foreground">No active tokens.</li>}
            </ul>
          </Card>
        )}
        <p className="text-xs text-muted-foreground">See what changed and who did it in the <Link className="underline" href="/admin/audit">audit log</Link> (admins).</p>
      </div>
    </>
  );
}
