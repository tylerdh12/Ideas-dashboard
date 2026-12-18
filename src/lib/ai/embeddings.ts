import "server-only";
import { env } from "../env";
import { AiError } from "./types";

/**
 * N&T Workspaces embeddings: POST {WORKSPACES_LLM_URL}/embed with the user's own embeddings key.
 * Body {instances:[{content}]}, answer {predictions:[{embeddings:{values:number[]}}]} (Vertex style).
 */
export async function embed(key: string, texts: string[]): Promise<number[][]> {
  if (!env.WORKSPACES_LLM_URL) throw new AiError("The Workspaces AI gateway isn't set up on this server", "config");
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 16) {
    const batch = texts.slice(i, i + 16);
    let res: Response;
    try {
      res = await fetch(`${env.WORKSPACES_LLM_URL.replace(/\/+$/, "")}/embed`, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(60_000),
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify({ instances: batch.map((content) => ({ content })) }),
      });
    } catch {
      throw new AiError("Could not reach the embeddings endpoint");
    }
    if (res.status === 401 || res.status === 403) throw new AiError("Your embeddings key was rejected", "auth");
    if (res.status === 429) throw new AiError("Embeddings are busy; try again shortly", "rate_limit");
    if (!res.ok) throw new AiError(`Embeddings error (${res.status})`);
    const body = (await res.json()) as { predictions?: { embeddings?: { values?: number[] } }[] };
    const vecs = (body.predictions ?? []).map((p) => p.embeddings?.values ?? []);
    if (vecs.length !== batch.length || vecs.some((v) => !v.length || v.some((x) => typeof x !== "number"))) throw new AiError("Embeddings came back in an unexpected format", "format");
    out.push(...vecs);
  }
  return out;
}

export function cosine(a: Float32Array, b: Float32Array) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

export const toBytes = (v: number[] | Float32Array) => Buffer.from(new Float32Array(v).buffer);
export const fromBytes = (b: Buffer) => new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));

/** ~2,000-character chunks on paragraph boundaries, capped so one huge file can't flood the index. */
export function chunkText(text: string, size = 2000, max = 40) {
  const parts = text.replace(/\r/g, "").split(/\n{2,}/);
  const chunks: string[] = [];
  let cur = "";
  for (const p of parts) {
    if ((cur + "\n\n" + p).length > size && cur) { chunks.push(cur); cur = ""; }
    cur = cur ? `${cur}\n\n${p}` : p;
    while (cur.length > size && chunks.length < max) { chunks.push(cur.slice(0, size)); cur = cur.slice(size); }
    if (chunks.length >= max) { cur = ""; break; }
  }
  if (cur.trim() && chunks.length < max) chunks.push(cur);
  return chunks.map((c) => c.trim()).filter(Boolean);
}
