/**
 * Application-level envelope encryption for sensitive fields, on top of the managed database's
 * own at-rest encryption. A database dump, snapshot, replica or over-privileged DB user sees
 * only ciphertext for these fields.
 *
 *  - Data keys (DEKs): random AES-256 keys in the DataKey table, stored only wrapped.
 *  - Key provider (KEK): AWS KMS (ENCRYPTION_PROVIDER=aws-kms, KMS_KEY_ID; set
 *    AWS_USE_FIPS_ENDPOINT=true for FIPS 140 validated endpoints) or a local master key
 *    from APP_ENCRYPTION_KEY (development only; refused in production by env validation).
 *  - Field format: enc:v1:<dataKeyId>:<iv>:<tag>:<ciphertext>  (AES-256-GCM, 96-bit IV)
 *  - Rotation: `pnpm keys:rotate` makes a new active DEK and re-encrypts rows; old DEKs stay
 *    available for reading until retired.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { DecryptCommand, EncryptCommand, KMSClient } from "@aws-sdk/client-kms";
import type { PrismaClient } from "@/generated/prisma/client";

/** Fields encrypted wherever they appear in a write (field names are unique to their models). */
export const ENCRYPTED_FIELDS = new Set([
  "description", "internalNotes", "bidStrategy", "competitors", "decisionRationale",
  "outcomeReason", "psmEmail", "incumbent", "aiBrief", "body", "apiKeyCipher", "tokenCipher", "embedKeyCipher",
  "lessonsLearned", "noBidOther", "salesDeclineReason", "reReviewReason",
]);
const PREFIX = "enc:v1:";

interface KeyProvider {
  name: string;
  keyRef: string;
  wrap(dek: Buffer): Promise<string>;
  unwrap(wrapped: string): Promise<Buffer>;
}

function localProvider(): KeyProvider {
  const raw = process.env.APP_ENCRYPTION_KEY;
  if (!raw) throw new Error("APP_ENCRYPTION_KEY is not set (needed for ENCRYPTION_PROVIDER=local)");
  const kek = createHash("sha256").update(Buffer.from(raw, "base64")).digest();
  return {
    name: "local",
    keyRef: "local",
    async wrap(dek) { return seal(kek, dek); },
    async unwrap(w) { return open(kek, w); },
  };
}

function kmsProvider(): KeyProvider {
  const keyId = process.env.KMS_KEY_ID;
  if (!keyId) throw new Error("KMS_KEY_ID is not set (needed for ENCRYPTION_PROVIDER=aws-kms)");
  const kms = new KMSClient({}); // region, credentials and AWS_USE_FIPS_ENDPOINT from the environment / IAM role
  const ctx = { app: "ideas-dashboard", purpose: "data-key" };
  return {
    name: "aws-kms",
    keyRef: keyId,
    async wrap(dek) {
      const r = await kms.send(new EncryptCommand({ KeyId: keyId, Plaintext: dek, EncryptionContext: ctx }));
      return Buffer.from(r.CiphertextBlob!).toString("base64");
    },
    async unwrap(w) {
      const r = await kms.send(new DecryptCommand({ CiphertextBlob: Buffer.from(w, "base64"), EncryptionContext: ctx }));
      return Buffer.from(r.Plaintext!);
    },
  };
}

function seal(key: Buffer, plain: Buffer) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([c.update(plain), c.final()]);
  return [iv, c.getAuthTag(), ct].map((b) => b.toString("base64")).join(":");
}
function open(key: Buffer, blob: string) {
  const [iv, tag, ct] = blob.split(":").map((s) => Buffer.from(s, "base64"));
  const d = createDecipheriv("aes-256-gcm", key, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(ct), d.final()]);
}

let providerCache: KeyProvider | null = null;
const keyProvider = () =>
  (providerCache ??= (process.env.ENCRYPTION_PROVIDER ?? "local") === "aws-kms" ? kmsProvider() : localProvider());

export function makeCipher(base: PrismaClient) {
  const deks = new Map<string, Promise<Buffer>>();
  let active: Promise<{ id: string; key: Buffer }> | null = null;

  const getDek = (id: string) => {
    if (!deks.has(id)) {
      deks.set(id, (async () => {
        const row = await base.dataKey.findUnique({ where: { id } });
        if (!row) throw new Error(`Unknown data key ${id}`);
        return keyProvider().unwrap(row.wrappedKey);
      })());
      deks.get(id)!.catch(() => deks.delete(id));
    }
    return deks.get(id)!;
  };

  const activeKey = () => {
    active ??= (async () => {
      let row = await base.dataKey.findFirst({ where: { active: true }, orderBy: { createdAt: "desc" } });
      if (!row) row = await createDataKey(base);
      return { id: row.id, key: await getDek(row.id) };
    })().catch((e) => { active = null; throw e; });
    return active;
  };

  return {
    resetActive() { active = null; },
    async encrypt(v: string) {
      if (v.startsWith(PREFIX)) return v;
      const k = await activeKey();
      return `${PREFIX}${k.id}:${seal(k.key, Buffer.from(v, "utf8"))}`;
    },
    /** Binary payloads (document bytes): returns the data key id and an iv|tag|ciphertext buffer. */
    async encryptBytes(plain: Buffer) {
      const k = await activeKey();
      const iv = randomBytes(12);
      const c = createCipheriv("aes-256-gcm", k.key, iv);
      const ct = Buffer.concat([c.update(plain), c.final()]);
      return { keyId: k.id, blob: Buffer.concat([iv, c.getAuthTag(), ct]) };
    },
    async decryptBytes(keyId: string, blob: Buffer) {
      const d = createDecipheriv("aes-256-gcm", await getDek(keyId), blob.subarray(0, 12));
      d.setAuthTag(blob.subarray(12, 28));
      return Buffer.concat([d.update(blob.subarray(28)), d.final()]);
    },
    async decrypt(v: string) {
      if (!v.startsWith(PREFIX)) return v; // legacy plaintext rows still read fine
      const rest = v.slice(PREFIX.length);
      const i = rest.indexOf(":");
      return open(await getDek(rest.slice(0, i)), rest.slice(i + 1)).toString("utf8");
    },
  };
}

export async function createDataKey(base: PrismaClient) {
  const p = keyProvider();
  const wrapped = await p.wrap(randomBytes(32));
  return base.dataKey.create({ data: { provider: p.name, wrappedBy: p.keyRef, wrappedKey: wrapped } });
}

async function walk(value: unknown, fn: (key: string, v: string) => Promise<string | null>): Promise<unknown> {
  if (Array.isArray(value)) return Promise.all(value.map((v) => walk(v, fn)));
  if (value && typeof value === "object" && !(value instanceof Date) && !Buffer.isBuffer(value) && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (typeof v === "string") out[k] = (await fn(k, v)) ?? v;
      else if (v && typeof v === "object" && "set" in v && typeof (v as { set: unknown }).set === "string" && ENCRYPTED_FIELDS.has(k))
        out[k] = { set: (await fn(k, (v as { set: string }).set)) ?? (v as { set: string }).set };
      else out[k] = await walk(v, fn);
    }
    return out;
  }
  return value;
}

const WRITE_OPS = new Set(["create", "createMany", "createManyAndReturn", "update", "updateMany", "updateManyAndReturn", "upsert"]);

export function withFieldEncryption(base: PrismaClient) {
  if (process.env.FIELD_ENCRYPTION === "off") return base.$extends({});
  const cipher = makeCipher(base);
  return base.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (model === "DataKey") return query(args);
          const a = args as Record<string, unknown>;
          if (WRITE_OPS.has(operation)) {
            for (const k of ["data", "create", "update"] as const)
              if (a[k]) a[k] = await walk(a[k], async (key, v) => (ENCRYPTED_FIELDS.has(key) ? cipher.encrypt(v) : null));
          }
          const result = await query(a as typeof args);
          return walk(result, async (_k, v) => (v.startsWith(PREFIX) ? cipher.decrypt(v) : null)) as Promise<typeof result>;
        },
      },
    },
  });
}
