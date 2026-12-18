import type { NoBidReason } from "@/generated/prisma/enums";

/** Carrie's standard no-bid reasons, agreed Nov 10. Order is the order people pick from. */
export const NO_BID_REASONS: { key: NoBidReason; label: string }[] = [
  { key: "OFF_NET_UNAVAILABLE", label: "Off-net unavailable" },
  { key: "PHYSICAL_DIVERSITY", label: "Physical diversity (route map)" },
  { key: "SMALL_BUSINESS_SET_ASIDE", label: "Small-business set-aside" },
  { key: "COMPRESSED_SCHEDULE", label: "Compressed schedule" },
  { key: "INVOICING_TERMS", label: "Invoicing terms" },
  { key: "G_INVOICING", label: "G-Invoicing / e-invoicing" },
  { key: "BELOW_MINIMUM", label: "Below minimum size" },
  { key: "LOW_PWIN", label: "Low PWin" },
  { key: "RESELLER_DISADVANTAGE", label: "Reseller disadvantage" },
  { key: "PRODUCT_NOT_SUPPORTED", label: "Product not supported" },
  { key: "OCONUS", label: "OCONUS" },
  { key: "RESOURCE_CAPACITY", label: "Resource capacity" },
  { key: "OTHER", label: "Other" },
];
export const NO_BID_LABEL = Object.fromEntries(NO_BID_REASONS.map((r) => [r.key, r.label])) as Record<NoBidReason, string>;
export const isNoBidReason = (v: string): v is NoBidReason => NO_BID_REASONS.some((r) => r.key === v);

/** Best-effort mapping of old free-text rationale to a standard reason (used by import). */
export function guessNoBidReasons(text: string | null | undefined): NoBidReason[] {
  if (!text) return [];
  const t = text.toLowerCase();
  const hits: NoBidReason[] = [];
  const rules: [RegExp, NoBidReason][] = [
    [/off[- ]?net|no (fiber|facilities)|not on[- ]?net/, "OFF_NET_UNAVAILABLE"],
    [/diversity|route map|diverse/, "PHYSICAL_DIVERSITY"],
    [/set[- ]?aside|small business|8\(a\)|sdvosb|hubzone/, "SMALL_BUSINESS_SET_ASIDE"],
    [/schedule|timeline|not enough time|short turn/, "COMPRESSED_SCHEDULE"],
    [/g[- ]?invoic|e[- ]?invoic/, "G_INVOICING"],
    [/invoic|billing terms|payment terms/, "INVOICING_TERMS"],
    [/too small|minimum|low value/, "BELOW_MINIMUM"],
    [/pwin|win prob|unlikely to win/, "LOW_PWIN"],
    [/resell|reseller/, "RESELLER_DISADVANTAGE"],
    [/not supported|don'?t (offer|support)|no product/, "PRODUCT_NOT_SUPPORTED"],
    [/oconus|overseas|outside (the )?(continental )?u\.?s/, "OCONUS"],
    [/capacity|bandwidth to respond|resourc/, "RESOURCE_CAPACITY"],
  ];
  for (const [re, k] of rules) if (re.test(t) && !hits.includes(k)) hits.push(k);
  return hits;
}
