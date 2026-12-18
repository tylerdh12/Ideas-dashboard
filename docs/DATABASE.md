# Database

## One database, two schemas

`DB_SCHEMA` picks the schema for both the app and migrations: `dev` for development (fake data only), `prod` for production. Raw SQL in the app names the schema explicitly.

```sql
CREATE SCHEMA dev;  CREATE SCHEMA prod;
CREATE ROLE ideas_dev  LOGIN PASSWORD '…';
CREATE ROLE ideas_prod LOGIN PASSWORD '…';
REVOKE ALL ON SCHEMA prod FROM PUBLIC;  REVOKE ALL ON SCHEMA dev FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA dev  TO ideas_dev;
GRANT USAGE, CREATE ON SCHEMA prod TO ideas_prod;
-- dev credentials can't see prod, and the reverse
```

Run migrations with each role: `DB_SCHEMA=prod pnpm db:migrate`. The seed refuses to run unless `APP_ENV=development` and the schema isn't `prod`.

## Encryption

- In transit: production refuses a `DATABASE_URL` without `sslmode=require|verify-ca|verify-full` (use `verify-full` with the provider's CA).
- At rest: the managed database's disk encryption, **plus** application-level envelope encryption (AES-256-GCM) of sensitive fields (descriptions, notes, strategy, competitors, incumbent, outcome reasons, contacts, AI briefs, API keys and tokens), every stored document chunk, and every search vector. Data keys are wrapped by AWS KMS in production (`ENCRYPTION_PROVIDER=aws-kms`). Rotate with `pnpm keys:rotate`.

## Size planning (50 GB plan)

| What | Rough size |
| --- | --- |
| Deals, notes, audit log | well under 1 GB for years of use |
| Documents (encrypted, 4 MB chunks) | the real driver: 1,000 deals × 10 MB ≈ 10 GB |
| Search vectors | ~3 KB per passage; ~50–150 MB per 1,000 deals |

Admin → Storage & Jobs shows the whole database size and warns at `STORAGE_WARN_GB` (default 40). Per-file limit: `MAX_UPLOAD_MB` (default 50). If documents outgrow the plan, set `STORAGE_BACKEND=s3` (SSE-KMS); existing files stay readable where they are.

pgvector isn't required: vectors are stored encrypted and compared in the app, which is fast at this scale and keeps them encrypted at rest.

## Backups

Use the provider's point-in-time recovery. Backups contain ciphertext for the encrypted fields; the KMS key is needed to read them, so protect and back up key access separately.
