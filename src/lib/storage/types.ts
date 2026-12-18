export type StoredObject = { kind: "POSTGRES" | "S3" | "LOCAL"; key: string; webUrl: string | null };

export interface StorageBackend {
  kind: StoredObject["kind"];
  put(input: { dealId: string; fileName: string; mimeType: string; bytes: Buffer; sha256: string }): Promise<StoredObject>;
  get(key: string): Promise<{ bytes: Buffer; mimeType?: string }>;
  remove(key: string): Promise<void>;
}
