import "server-only";
import { db } from "./db";

import { AlertRules, DEFAULT_ALERT_RULES } from "./alert-rules";
export { AlertRules, DEFAULT_ALERT_RULES };

export async function getAlertRules(): Promise<AlertRules> {
  const row = await db.setting.findUnique({ where: { key: "alertRules" } });
  const parsed = AlertRules.safeParse({ ...DEFAULT_ALERT_RULES, ...((row?.value as object) ?? {}) });
  return parsed.success ? parsed.data : DEFAULT_ALERT_RULES;
}

export async function saveAlertRules(rules: AlertRules, userId: string) {
  const value = AlertRules.parse(rules);
  await db.setting.upsert({ where: { key: "alertRules" }, create: { key: "alertRules", value, updatedById: userId }, update: { value, updatedById: userId } });
}

export async function bumpCounter(key: string, by = 1) {
  if (by <= 0) return;
  await db.counter.upsert({ where: { key }, create: { key, value: by }, update: { value: { increment: by } } });
}
export async function readCounter(key: string) {
  return (await db.counter.findUnique({ where: { key } }))?.value ?? 0;
}
