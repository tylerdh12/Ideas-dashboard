import { createHash } from "node:crypto";

/**
 * Redaction for audit logs. Audit payloads must never contain tokens, email
 * addresses or message/document bodies. Emails become a short stable hash so
 * you can still tell recipients apart without storing who they were.
 */

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
/** Argument names whose values are content, not metadata. */
const CONTENT_KEYS = new Set(["body", "content", "text", "values", "replace", "description"]);
const SECRET_KEYS = /token|secret|password|authorization|api[_-]?key/i;

export function maskEmails(s: string): string {
  return s.replace(EMAIL_RE, (m) => `<email:${createHash("sha256").update(m.toLowerCase()).digest("hex").slice(0, 8)}>`);
}

export function redactArgs(args: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args)) {
    if (SECRET_KEYS.test(k)) {
      out[k] = "[secret]";
    } else if (CONTENT_KEYS.has(k)) {
      out[k] = describeContent(v);
    } else {
      out[k] = redactValue(v);
    }
  }
  return out;
}

function describeContent(v: unknown): string {
  if (typeof v === "string") return `[${v.length} chars]`;
  if (Array.isArray(v)) return `[${v.length} items]`;
  return "[redacted]";
}

function redactValue(v: unknown): unknown {
  if (typeof v === "string") return maskEmails(v.length > 200 ? `${v.slice(0, 199)}…` : v);
  if (Array.isArray(v)) return v.map(redactValue);
  if (v && typeof v === "object") return redactArgs(v as Record<string, unknown>);
  return v;
}

/** Strip anything token-like from an error message before it is logged. */
export function scrubError(message: string): string {
  return maskEmails(message.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/g, "Bearer [secret]"));
}
