/** Email templates for handing a deal to Sales or Contracts (Carrie and Tyler, Jul 10). */
export const TEMPLATE_VARS = ["ideasId", "title", "agency", "userAgency", "dueDate", "internalDueDate", "value", "owners", "link", "crmOpportunityId", "senderName"] as const;
export type TemplateVars = Partial<Record<(typeof TEMPLATE_VARS)[number], string>>;

export const DEFAULT_TEMPLATES = [
  {
    key: "sales",
    name: "Send to Sales",
    to: "",
    cc: "",
    marksSentToSales: true,
    subject: "IDEAS {{ideasId}}: {{title}} (due {{dueDate}})",
    body: `Hi,

A new IDEAS opportunity is ready for you to review:

{{ideasId}}: {{title}}
Agency: {{agency}}
Proposal due: {{dueDate}}
Estimated value: {{value}}
Owners: {{owners}}

Please reply to confirm you've picked it up, or let us know if you're declining it and why.

Details: {{link}}

Thanks,
{{senderName}}`,
  },
  {
    key: "contracts",
    name: "Send to Contracts",
    to: "",
    cc: "",
    marksSentToSales: false,
    subject: "Bid-ready: IDEAS {{ideasId}} {{title}}",
    body: `Hi,

We're bidding IDEAS {{ideasId}} ({{title}}). Please accept the task in the IDEAS portal.

Agency: {{agency}}
Proposal due: {{dueDate}}
Internal due: {{internalDueDate}}
Opportunity ID: {{crmOpportunityId}}

Details: {{link}}

Thanks,
{{senderName}}`,
  },
];

/** Fills {{name}} placeholders. Unknown or empty values become "not set" so a draft never shows raw braces. */
export function fillTemplate(text: string, vars: TemplateVars) {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => (vars as Record<string, string | undefined>)[k]?.trim() || "not set");
}

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
/** Splits and validates a recipient list ("a@x.gov, b@y.gov"). Returns null if any address is invalid. */
export function parseRecipients(list: string): string[] | null {
  const parts = list.split(/[,;\s]+/).map((s) => s.trim()).filter(Boolean);
  return parts.every((p) => EMAIL.test(p)) ? parts : null;
}
