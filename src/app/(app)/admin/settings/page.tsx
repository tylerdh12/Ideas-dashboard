import { Card, CardHeader, PageHeader } from "@/components/ui";
import { AlertRulesForm, TemplateForm } from "@/components/admin/settings-forms";
import { requirePageRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { getAlertRules } from "@/lib/settings";
import { ACTIVE_STAGES, STAGE_META } from "@/lib/stages";
import { DEFAULT_TEMPLATES, TEMPLATE_VARS } from "@/lib/templates";

export const metadata = { title: "Alert rules & emails" };

export default async function AdminSettings() {
  await requirePageRole("ADMIN");
  const [rules, saved] = await Promise.all([getAlertRules(), db.emailTemplate.findMany()]);
  const templates = DEFAULT_TEMPLATES.map((d) => {
    const s = saved.find((t) => t.key === d.key);
    return s ? { key: s.key, name: s.name, to: s.to, cc: s.cc, subject: s.subject, body: s.body } : d;
  });
  return (
    <>
      <PageHeader title="Alert rules & emails" description="How long deals can sit before they're flagged, and the hand-off emails people draft from a deal. Changes are in the audit log." />
      <div className="space-y-4">
        <Card>
          <CardHeader title="Alert rules" description="Used by the Alerts page and the daily digest." />
          <AlertRulesForm rules={rules} stages={ACTIVE_STAGES.map((s) => ({ key: s, label: STAGE_META[s].label }))} />
        </Card>
        {templates.map((t) => (
          <Card key={t.key}>
            <CardHeader title={`Email template: ${t.name}`} description={t.key === "sales" ? "Drafting this marks the deal as sent to sales and starts the acknowledgment clock." : "For handing a bid-ready deal to Contracts."} />
            <TemplateForm t={t} vars={TEMPLATE_VARS} />
          </Card>
        ))}
      </div>
    </>
  );
}
