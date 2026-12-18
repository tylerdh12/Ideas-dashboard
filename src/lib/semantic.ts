import "server-only";
import { blobCipher, db, rawDb } from "./db";
import { embedModelAllowed } from "./ai/policy";
import { chunkText, cosine, embed, fromBytes, toBytes } from "./ai/embeddings";
import { extractText } from "./extract-text";
import { enqueue, registerJob } from "./jobs";
import { storageFor } from "./storage";

/** Whose embeddings key to use: the person who made the change, if they saved one. */
async function embedKeyFor(userId: string) {
  const s = await db.aiSettings.findUnique({ where: { userId }, select: { embedKeyCipher: true, embedModel: true } });
  if (!s?.embedKeyCipher || !s.embedModel || !embedModelAllowed(s.embedModel)) return null;
  return { key: s.embedKeyCipher /* decrypted by the db layer */, model: s.embedModel };
}

/** Queue a re-index of one deal (deal text, notes, documents). Never blocks or fails the user's edit. */
export async function queueIndex(opportunityId: string, userId: string) {
  try {
    if (!(await embedKeyFor(userId))) return;
    await enqueue("embed.deal", { opportunityId, userId }, `embed:${opportunityId}`, 5_000);
  } catch (e) {
    console.error("could not queue embedding", (e as Error).message);
  }
}

async function store(model: string, opportunityId: string, sourceType: "DEAL" | "NOTE" | "DOCUMENT", sourceId: string, vecs: number[][]) {
  await rawDb.embedding.deleteMany({ where: { sourceType, sourceId } });
  for (const [i, v] of vecs.entries()) {
    const { keyId, blob } = await blobCipher.encryptBytes(toBytes(v));
    await rawDb.embedding.create({ data: { opportunityId, sourceType, sourceId, chunkIdx: i, dims: v.length, model, keyId, vector: blob } });
  }
}

export async function indexDeal(opportunityId: string, userId: string) {
  const k = await embedKeyFor(userId);
  if (!k) return;
  const { key, model } = k;
  const d = await db.opportunity.findUnique({
    where: { id: opportunityId },
    include: { agency: true, notes: { select: { id: true, body: true } }, documents: { select: { id: true, mimeType: true, storage: true, storageKey: true, cui: true } } },
  });
  if (!d) return;
  // CUI is never sent to the embeddings model; drop anything already indexed for this deal.
  if (d.containsCui) { await rawDb.embedding.deleteMany({ where: { opportunityId } }); return; }
  const dealText = [d.title, d.agency?.name, d.contractingOffice, d.description, d.bidStrategy, d.setAside, d.contractVehicle].filter(Boolean).join("\n");
  await store(model, d.id, "DEAL", d.id, await embed(key, [dealText.slice(0, 6000)]));
  for (const n of d.notes) await store(model, d.id, "NOTE", n.id, await embed(key, chunkText(n.body, 2000, 5)));
  const have = new Set((await rawDb.embedding.findMany({ where: { opportunityId, sourceType: "DOCUMENT", model }, select: { sourceId: true }, distinct: ["sourceId"] })).map((e) => e.sourceId));
  for (const doc of d.documents) {
    if (doc.cui) { await rawDb.embedding.deleteMany({ where: { sourceType: "DOCUMENT", sourceId: doc.id } }); continue; }
    if (have.has(doc.id)) continue; // documents don't change once stored
    const { bytes } = await storageFor(doc.storage).get(doc.storageKey);
    const text = await extractText(bytes, doc.mimeType);
    if (text) await store(model, d.id, "DOCUMENT", doc.id, await embed(key, chunkText(text)));
  }
}

registerJob("embed.deal", async (p) => indexDeal(String(p.opportunityId), String(p.userId)));

async function loadVectors(where: Parameters<typeof rawDb.embedding.findMany>[0] extends infer A ? A extends { where?: infer W } ? W : never : never) {
  const rows = await rawDb.embedding.findMany({ where, select: { opportunityId: true, sourceType: true, sourceId: true, keyId: true, vector: true, dims: true, model: true } });
  return Promise.all(rows.map(async (r) => ({ ...r, v: fromBytes(await blobCipher.decryptBytes(r.keyId, Buffer.from(r.vector))) })));
}

/** Meaning-based search across deals, notes and documents with the user's own embeddings key. */
export async function semanticSearch(userId: string, query: string, limit = 20) {
  const k = await embedKeyFor(userId);
  if (!k) throw new Error("Add your Workspaces embeddings key in Profile → AI to search by meaning");
  const [q] = await embed(k.key, [query.slice(0, 2000)]);
  const qv = new Float32Array(q);
  const rows = await loadVectors({ model: k.model, dims: q.length });
  const best = new Map<string, { score: number; via: string }>();
  for (const r of rows) {
    const s = cosine(qv, r.v);
    const cur = best.get(r.opportunityId);
    if (!cur || s > cur.score) best.set(r.opportunityId, { score: s, via: r.sourceType });
  }
  return [...best.entries()].map(([id, x]) => ({ id, ...x })).sort((a, b) => b.score - a.score).slice(0, limit);
}

/** Past decided deals most like this one, from the stored deal vectors (no key or model call needed). */
export async function similarDecided(opportunityId: string, limit = 5) {
  const mine = await loadVectors({ opportunityId, sourceType: "DEAL" });
  mine.sort((a, b) => (a.model === "text-embedding-005" ? -1 : 1) - (b.model === "text-embedding-005" ? -1 : 1));
  if (!mine.length) return [];
  const me = mine[0];
  const decided = await db.opportunity.findMany({ where: { stage: { in: ["WON", "LOST"] }, id: { not: opportunityId } }, select: { id: true } });
  const others = await loadVectors({ sourceType: "DEAL", model: me.model, dims: me.dims, opportunityId: { in: decided.map((d) => d.id) } });
  return others.map((o) => ({ id: o.opportunityId, score: cosine(me.v, o.v) })).sort((a, b) => b.score - a.score).slice(0, limit);
}
