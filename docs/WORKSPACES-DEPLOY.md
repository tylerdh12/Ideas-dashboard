# Deploy on N&T Workspaces

This guide takes the app from source code to two running apps on N&T Workspaces **Manage & Deploy**:
**IDEAS (dev)**, built from branch `dev`, and **IDEAS**, built from branch `main`. Both use the
**strategic-pursuits** PostgreSQL database, each in its own schema.

Nothing here needs GitHub, GitHub Actions or a container registry. The platform builds the app from
source inside the Verizon build, from the repository on Verizon GitLab.

## What runs

One container per app. On start (`npm start`, which runs `scripts/platform.ts`) it:

1. reads the database credential that the platform injects (`CATALYST_CRED_STRATEGIC_PURSUITS`);
2. checks every setting and refuses to start with an unsafe one (the log says which);
3. checks that `DB_SCHEMA` is this app's own schema (see [Shared database rules](#shared-database-rules));
4. applies database migrations to that schema;
5. creates the first admin, if you set `BOOTSTRAP_ADMIN_EMAIL` and there is no admin yet;
6. on dev only, loads fake demo data into an empty schema, if you set `SEED_DEMO_DATA=true`;
7. starts the web server on `PORT`;
8. runs the background jobs and the schedule in the same container: weekday digest at 7 AM, nightly
   Sheet reconcile, outcome mailbox scan every 4 hours. There is no cron to set up.

Several replicas are safe: each job is claimed once in the database.

## Before you start

You need:

- access to Verizon GitLab (`gitlab.verizon.com`) to create a project;
- the **strategic-pursuits** database listed under **Databases** in N&T Workspaces;
- the app's database role must be able to create a schema in that database, **or** a DBA creates the
  two schemas for it once (step 2);
- the address of the Workspaces Integration Actions API (ends in `/api/actions`) and of the LLM
  gateway (ends in `/api/llm`), from the **API Token** and **LLM Keys** pages. They go into
  environment variables; they are never written into the code.

## Step 1: Move the repository to Verizon GitLab

On a computer that can reach both GitHub and Verizon GitLab:

1. In GitLab, create an empty **private** project, for example `ideas-dashboard`, with no README.
2. Copy everything, with all branches and tags:

   ```sh
   git clone --mirror https://github.com/tylerdh12/Ideas-dashboard.git
   cd Ideas-dashboard.git
   git push --mirror https://gitlab.verizon.com/<your-group>/ideas-dashboard.git
   ```

3. In GitLab, **Settings > Repository**: set the default branch to `main`, and protect `main` and
   `dev` (no force push; `main` only by merge request).
4. From now on, work in GitLab. The `.github/` folder is ignored there and can stay or go.

## Step 2: Prepare the schemas in strategic-pursuits

The app uses two schemas of its own: `ideas_dev` and `ideas_prod`. It creates them on first start if its
role is allowed to. If not, ask the DBA to run this once (replace `<app_role>` with the role in the
strategic-pursuits credential):

```sql
CREATE SCHEMA IF NOT EXISTS ideas_dev  AUTHORIZATION <app_role>;
CREATE SCHEMA IF NOT EXISTS ideas_prod AUTHORIZATION <app_role>;
```

Nothing else is needed: no extensions, nothing in `public`.

## Step 3: Create the dev app

**Manage & Deploy > Deploy a New Application > Git Deploy**:

| Field | Value |
|---|---|
| Repository | the GitLab project from step 1 |
| Branch | `dev` |
| Subfolder | leave empty (the app is at the repository root) |
| Auto-sync | on, so each change merged into `dev` deploys |
| Framework | **Next.js** (read from `catalyst.toml`) |
| Dashboard Name | `IDEAS (dev)` |
| Entry Point | leave as auto-detected |
| Description | `DISA / EIS solicitations tracker (development, fake data)` |
| Tags | `ideas`, `dev` |
| Documentation | upload this file |
| Team | your team |
| Inject Credentials | **strategic-pursuits** (becomes `CATALYST_CRED_STRATEGIC_PURSUITS`) |
| Storage volume | none. Documents are stored encrypted in the database. A volume would also limit the app to one replica. |
| Auto sizing | on; give it at least 1 GiB of memory (web server plus background jobs) |

**Environment Variables** (paste, then fill in the `<...>` values; one per line):

```
APP_ENV=development
APP_URL=<the dev app's URL>
DATABASE_CREDENTIAL=STRATEGIC_PURSUITS
DB_SCHEMA=ideas_dev
DB_SSLMODE=require
AUTH_SECRET=<openssl rand -base64 32>
AUTH_WORKSPACES=true
WORKSPACES_ACTIONS_URL=<Integration Actions API URL, ending in /api/actions>
WORKSPACES_LLM_URL=<LLM gateway URL, ending in /api/llm>
ENCRYPTION_PROVIDER=local
APP_ENCRYPTION_KEY=<openssl rand -base64 32, a different one from production>
ALLOW_LOCAL_KEY_IN_PRODUCTION=true
STORAGE_BACKEND=postgres
ALLOW_UNSCANNED_UPLOADS=true
BOOTSTRAP_ADMIN_EMAIL=<your work email>
SEED_DEMO_DATA=true
```

Deploy. The log should show, in order:

```
[platform] database from CATALYST_CRED_STRATEGIC_PURSUITS (url): <host>/<db> schema=ideas_dev sslmode=require
[platform] schema ideas_dev is new or empty; migrations will create it
[platform] applying migrations to schema ideas_dev
[platform] first admin created; they can sign in with their Workspaces token
[platform] loading Faker demo data into the empty schema
[platform] starting web on port <PORT>
[platform] worker and schedule running (timezone America/New_York)
```

Open the app and sign in with your Workspaces API token. You are the admin; invite everyone else from
**Admin > Team members**.

## Step 4: Create the production app

Same as step 3, with these differences:

| Field | Value |
|---|---|
| Branch | `main` |
| Auto-sync | on is fine: `main` changes only when a release is merged |
| Dashboard Name | `IDEAS` |

Environment variables:

```
APP_ENV=production
APP_URL=<the production app's URL>
DATABASE_CREDENTIAL=STRATEGIC_PURSUITS
DB_SCHEMA=ideas_prod
DB_SSLMODE=require
AUTH_SECRET=<a new openssl rand -base64 32>
AUTH_WORKSPACES=true
WORKSPACES_ACTIONS_URL=<Integration Actions API URL>
WORKSPACES_LLM_URL=<LLM gateway URL>
ENCRYPTION_PROVIDER=local
APP_ENCRYPTION_KEY=<a new openssl rand -base64 32; keep a copy somewhere safe>
ALLOW_LOCAL_KEY_IN_PRODUCTION=true
STORAGE_BACKEND=postgres
ALLOW_UNSCANNED_UPLOADS=true
BOOTSTRAP_ADMIN_EMAIL=<your work email>
```

Never set `SEED_DEMO_DATA` here: production never gets fake data (the app also refuses it).

**Keep `APP_ENCRYPTION_KEY` safe.** Sensitive fields and every document are encrypted with it. Losing it
means losing that data; changing it needs `npm run keys:rotate`. Use a different key for each app.

## Every environment variable

Required ones are in **bold**. `CATALYST_*` names are reserved by the platform: don't set them yourself.

### Database

| Variable | Value | Notes |
|---|---|---|
| **`DATABASE_CREDENTIAL`** | `STRATEGIC_PURSUITS` | Which injected credential to use (`CATALYST_CRED_<name>`). Optional when only one credential is injected. |
| **`DB_SCHEMA`** | `ideas_dev` / `ideas_prod` | The app's own schema. `public` is refused. |
| `DB_SSLMODE` | `require` (default) | Used when the credential doesn't say. `verify-full` checks the server certificate; `no-verify` encrypts without checking it, for a database whose certificate isn't trusted by the container. |
| `DB_ALLOW_NO_TLS` | `true` | Only if the platform database has no TLS at all; then also set `DB_SSLMODE=disable`. |
| `DATABASE_URL` | postgres URL | Instead of an injected credential. Wins over `DATABASE_CREDENTIAL`. |
| `MIGRATE_ON_START` | `true` (default) | `false` skips migrations at start. |

The injected credential can be a `postgresql://` URL, JSON (`host`, `port`, `user`/`username`, `password`,
`database`/`dbname`, optional `sslmode`), libpq `key=value` pairs, or split variables
(`CATALYST_CRED_STRATEGIC_PURSUITS_HOST`, `_PORT`, `_USER`, `_PASSWORD`, `_DATABASE`). The start-up log
names the shape it found, never the values.

### App, sign-in and encryption

| Variable | Value | Notes |
|---|---|---|
| **`APP_ENV`** | `development` / `production` | |
| **`APP_URL`** | the app's URL | Used in links written to Drive, Sheets and emails. |
| **`AUTH_SECRET`** | 32+ random characters | `openssl rand -base64 32`. Different per app. |
| **`AUTH_WORKSPACES`** | `true` | Sign-in with a Workspaces API token. Required. |
| **`WORKSPACES_ACTIONS_URL`** | `https://…/api/actions` | Sign-in and every Google Workspace feature. |
| `AUTH_ALLOWED_DOMAINS` | e.g. `verizon.com` | Optional: only these email domains may sign in. |
| `AUTH_REVERIFY_MINUTES` | `15` | How often a sign-in is re-checked. |
| **`ENCRYPTION_PROVIDER`** | `local` | `aws-kms` (with `KMS_KEY_ID`, `AWS_REGION`) if AWS KMS is available. |
| **`APP_ENCRYPTION_KEY`** | `openssl rand -base64 32` | With `local`. |
| **`ALLOW_LOCAL_KEY_IN_PRODUCTION`** | `true` | Acknowledges the key lives in the platform's settings instead of KMS. |
| `BOOTSTRAP_ADMIN_EMAIL` | your work email | First admin, only while there is none. Can stay set. |
| `BOOTSTRAP_ADMIN_ROLE` | `ADMIN` / `DEVELOPER` | |
| `BOOTSTRAP_ADMIN_NAME` | your name | |
| `SEED_DEMO_DATA` | `true` | Dev only: fake data into an empty schema. Ignored in production. |
| `PORT` | set by the platform | The app listens on it (default 3000). |

### Documents

| Variable | Value | Notes |
|---|---|---|
| `STORAGE_BACKEND` | `postgres` (default) | Encrypted in the database. `s3` needs `S3_BUCKET`. |
| **`ALLOW_UNSCANNED_UPLOADS`** | `true` | Needed unless a ClamAV service is reachable; then set `MALWARE_SCAN=clamav`, `CLAMAV_HOST`, `CLAMAV_PORT` instead. |
| `MAX_UPLOAD_MB` | `50` | |
| `STORAGE_WARN_GB` | `40` | Admins are warned when stored documents pass this. |

### Google Workspace features (all optional)

| Variable | Notes |
|---|---|
| `DRIVE_SYNC=workspaces` and `GDRIVE_PARENT_FOLDER_ID` | Copies document text into one Drive folder per deal, for Gemini. One parent folder per app. |
| `SHEET_MIRROR_ID` and `SHEET_MIRROR_OWNER` | Live one-way copy of the data into a Google Sheet. One sheet per app. |
| `BID_TEMPLATE_FILE_IDS` | Drive files copied into a deal's folder when it turns to Pursue. |
| `OUTCOME_MAILBOX_OWNER`, `OUTCOME_MAIL_QUERY`, `OUR_COMPANY_NAMES` | Reads award and no-bid notices from that person's Gmail and suggests outcomes. |

### AI (optional)

| Variable | Notes |
|---|---|
| `WORKSPACES_LLM_URL` | LLM gateway. Each person adds their own keys under **Settings > AI**. |
| `AI_FEATURES` | `false` hides AI for everyone. |
| `AI_ALLOWED_MODELS`, `AI_ALLOWED_EMBED_MODELS`, `AI_ALLOWED_PROVIDERS` | Defaults allow Gemini through the gateway only. |

### Background jobs and schedule

| Variable | Default | Notes |
|---|---|---|
| `RUN_WORKER` | `true` | `false` only if a separate worker runs. |
| `APP_TIMEZONE` | `America/New_York` | For the schedule below. |
| `DIGEST_HOUR` | `7` | Weekday digest email (opt-in per person). |
| `OUTCOME_SCAN_HOURS` | `4` | `0` turns the mailbox scan off. |
| `CRON_TOKEN` | unset | Only to call `/api/cron/*` from outside. |

## Shared database rules

strategic-pursuits is shared with other apps. This app:

- **only ever reads and writes its own schema**, the one in `DB_SCHEMA`. Every table, the migration
  history (`_prisma_migrations`) and every query are in that schema;
- **refuses the `public` schema** (unless `DB_ALLOW_PUBLIC_SCHEMA=true`, which you should not set on a
  shared database);
- **refuses a schema another app uses**: if the schema already has tables and no migration history of
  this app, or migration history from another app, it stops before changing anything;
- creates no extensions, roles, functions or anything outside its schema;
- never drops or empties a schema. Removing the app's data is a manual DBA step:
  `DROP SCHEMA ideas_dev CASCADE` (dev only, and only after checking the name).

Use a different schema for each app (`ideas_dev`, `ideas_prod`). Two apps must never share one.

## Updating and rolling back

- **Dev:** merge into `dev`. With Auto-sync the dev app rebuilds and migrates on start.
- **Production:** merge `dev` into `main` with a merge request, then tag the release (`vX.Y.Z`) in
  GitLab. With Auto-sync the production app rebuilds from `main`.
- **Rolling back:** point the production app's branch at the previous release tag (or revert on `main`).
  Normal releases only add tables and columns, so the older code runs on the newer schema.

## Troubleshooting

| Log line | Fix |
|---|---|
| `no database: set DATABASE_URL, or inject a credential…` | Add **strategic-pursuits** under Inject Credentials, and `DATABASE_CREDENTIAL=STRATEGIC_PURSUITS`. |
| `ambiguous: set DATABASE_CREDENTIAL` | More than one credential is injected: say which. |
| `(missing host, user or database)` | The credential's shape isn't recognised. Send the log line (it names the shape, not the values). |
| `set DB_SCHEMA to this app's own schema` | Add `DB_SCHEMA=ideas_dev` or `ideas_prod`. |
| `schema … already holds … table(s)` or `migration(s) from another app` | That schema belongs to someone else. Pick another name. |
| `permission denied for database` during migrations | The role can't create the schema: do step 2. |
| `self-signed certificate` / `unable to verify` | Set `DB_SSLMODE=no-verify`. |
| `ZodError` with a `path` | A setting is missing or unsafe; the `message` says which. |

## Building elsewhere

`npm install && npm run build && npm start` is the whole build and start. pnpm works the same way
(`pnpm install && pnpm build && pnpm start`). To build a container instead, the `Dockerfile`'s last
stage (`platform`) runs the same start; set `--build-arg NODE_IMAGE=<internal mirror>/node:22-alpine`
if Docker Hub isn't reachable.
