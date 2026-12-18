import "server-only";
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { env } from "../env";
import type { StorageBackend } from "./types";

let client: S3Client | null = null;
const s3 = () => (client ??= new S3Client({ region: env.AWS_REGION, endpoint: env.S3_ENDPOINT, forcePathStyle: Boolean(env.S3_ENDPOINT), useFipsEndpoint: process.env.AWS_USE_FIPS_ENDPOINT === "true" }));

/** S3 (or any S3-compatible store). Objects are encrypted with SSE-KMS; keys never contain user-supplied names. */
export const s3Backend: StorageBackend = {
  kind: "S3",
  async put({ dealId, fileName, mimeType, bytes, sha256 }) {
    const key = `${process.env.DB_SCHEMA ?? "public"}/deals/${dealId}/${sha256}`;
    await s3().send(new PutObjectCommand({
      Bucket: env.S3_BUCKET, Key: key, Body: bytes, ContentType: mimeType,
      ContentDisposition: `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      ServerSideEncryption: "aws:kms", SSEKMSKeyId: env.S3_KMS_KEY_ID ?? env.KMS_KEY_ID, ChecksumSHA256: Buffer.from(sha256, "hex").toString("base64"),
    }));
    return { kind: "S3", key, webUrl: null };
  },
  async get(key) {
    const r = await s3().send(new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
    return { bytes: Buffer.from(await r.Body!.transformToByteArray()), mimeType: r.ContentType };
  },
  async remove(key) {
    await s3().send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
  },
};
