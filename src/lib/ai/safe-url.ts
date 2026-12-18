import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { env } from "../env";

/**
 * Users can point the app at their own AI endpoint, which means the server makes requests to a
 * URL a user typed. To prevent SSRF into the internal network or cloud metadata service:
 * https only, and the host must not resolve to a private, loopback or link-local address,
 * unless it is listed in AI_ALLOWED_BASE_URLS (e.g. your internal LiteLLM proxy).
 */
const allowlist = () => (env.AI_ALLOWED_BASE_URLS ?? "").split(",").map((s) => s.trim().replace(/\/+$/, "")).filter(Boolean);

function isPrivate(ip: string): boolean {
  if (isIP(ip) === 6) {
    const l = ip.toLowerCase();
    if (l === "::1" || l === "::" || l.startsWith("fc") || l.startsWith("fd") || l.startsWith("fe80")) return true;
    const m = l.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    return m ? isPrivate(m[1]) : false;
  }
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

export async function assertSafeBaseUrl(raw: string) {
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error("Not a valid URL"); }
  const normalized = `${url.origin}${url.pathname}`.replace(/\/+$/, "");
  if (allowlist().some((a) => normalized === a || normalized.startsWith(`${a}/`))) return normalized;
  if (url.protocol !== "https:") throw new Error("Endpoint must use https");
  if (url.username || url.password) throw new Error("Put credentials in the API key field, not the URL");
  const addrs = isIP(url.hostname) ? [{ address: url.hostname }] : await lookup(url.hostname, { all: true }).catch(() => []);
  if (!addrs.length) throw new Error("Endpoint host does not resolve");
  if (addrs.some((a) => isPrivate(a.address))) throw new Error("Endpoint resolves to a private address; ask an admin to allowlist it");
  return normalized;
}
