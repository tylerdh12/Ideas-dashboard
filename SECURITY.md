# Security

This app holds federal deal data. This document lists every risk we assessed, what the code
does about it, and what is left for the people who deploy and run it. Each row names the file
that carries the control so a reviewer can check it.

Status key: **Fixed** (control is in the code and tested or smoke-tested), **Ops** (needs a
deployment setting or a process), **Residual** (accepted risk, with the reason).

## 1. Data in the system

| Risk | Control | Status |
|---|---|---|
| Real deal or employee data leaks through dev or demo use | The repo ships no real data. `prisma/seed.ts` writes Faker data and placeholder users (`*@example.com`) only, and refuses to run in production or against a schema named like prod. | Fixed |
| Dev and prod data mix | Each environment has its own Postgres schema (`DB_SCHEMA`), set per container. Raw SQL is schema-qualified (`src/lib/jobs.ts`, `src/lib/storage/postgres.ts`). | Fixed |
| Data readable at rest (disk, backups, DB admin) | Envelope encryption: sensitive fields (`enc:v1:`), document bytes and embedding vectors are encrypted with AES-256-GCM data keys, wrapped by a master key (local) or AWS KMS in prod (`src/lib/crypto/*`, `src/lib/field-encryption.ts`). `scripts/rotate-keys.ts` rotates keys. Also turn on volume/storage encryption on the platform. | Fixed + Ops |
| Data readable in transit to the DB | Prod requires `sslmode=require` or stricter in `DATABASE_URL` (`src/lib/env.ts`, `src/lib/db-url.ts`). | Fixed |
| Secrets committed to git | `.env*` is git-ignored except `.env.example`, which holds placeholders only. | Fixed |

## 2. Sign-in and identity

The platform signs people in through SSO that this app can't connect to. Instead, a user pastes
their own N&T Workspaces integration token. The app calls the Workspaces Calendar endpoint with
it, and the user's primary calendar id is their verified work email (`src/lib/workspaces.ts`).

| Risk | Control | Status |
|---|---|---|
| Anyone with a link signs in | Invite only: the email must belong to an active user an admin invited, and match `ALLOWED_EMAIL_DOMAINS` (`src/auth.ts`). Uninvited valid tokens are refused and audited (`auth.denied`). | Fixed |
| A stolen Workspaces token lets someone act as that user | Same as the platform itself: the token *is* the user's credential. We store it encrypted, re-check it against Workspaces every `AUTH_REVERIFY_MINUTES` (default 15), end the session if Workspaces rejects it or the email changes, and audit `auth.revoked`. Sessions last 8 hours. Users revoke a token in Workspaces to cut access everywhere. | Residual (documented) |
| Token guessing / brute force | Rate limits: 60 sign-in attempts per minute overall, 5 per token per minute (`src/auth.ts`, `src/lib/rate-limit.ts`). | Fixed |
| A user stores someone else's Workspaces token | Saving a token on the profile checks the token's email equals the user's own (`src/app/actions/integrations.ts`). | Fixed |
| Dev sign-in left on in prod | The `dev` login provider exists only when `NODE_ENV` is not production, and prod requires `AUTH_WORKSPACES=true` (`src/lib/env.ts`). | Fixed |
| Workspaces outage locks everyone out | A network error (not a rejection) gives a 60 minute grace window, then signs the user out. | Residual |
| Rate limiter is per process | With several replicas each keeps its own counts. Run one app replica, or move the limiter to Postgres. | Residual |

## 3. Roles and access

Roles: **Developer** (sees everything, can view as any user), **Admin** (manages everything,
only role that invites), **User** (edits deals), **Read-only**. See `src/lib/auth.ts`.

| Risk | Control | Status |
|---|---|---|
| A basic user changes admin settings | Every server action and page checks the role on the server (`requireRole`, `requirePageRole`); the UI hiding a button is not the control. | Fixed |
| An admin makes themselves Developer | Only a Developer can grant Developer (`src/app/actions/admin.ts`). | Fixed |
| Locking out every admin | Can't suspend yourself; at least one active Admin or Developer must remain. | Fixed |
| Suspended user keeps access | Suspending revokes their API tokens and deletes their stored Workspaces token; the next request ends the session. | Fixed |
| "View as" used to act as someone else | View-as is read-only: any write while viewing as returns an error. It shows an amber banner, and start and stop are audited (`viewas.start`, `viewas.stop`). | Fixed |

## 4. Web application

| Risk | Control | Status |
|---|---|---|
| Cross-site scripting | React escapes output; a per-request nonce CSP blocks injected scripts (`src/proxy.ts`). No `dangerouslySetInnerHTML` on user data. | Fixed |
| Clickjacking, sniffing, referrer leaks | `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `nosniff`, HSTS, strict referrer, permissions policy, `noindex` (`next.config.ts`). | Fixed |
| CSRF | Server actions check origin (Next.js); API routes need a Bearer token, not cookies. | Fixed |
| SQL injection | Prisma parameterizes queries; the few raw queries use tagged templates with no user input in identifiers. | Fixed |
| CSV / spreadsheet formula injection | Exports and the sheet mirror prefix text cells that start with `= + - @` (`src/lib/csv.ts`). | Fixed |
| Server-side request forgery from user-supplied AI URLs | Custom AI base URLs must be https and resolve to public addresses; redirects are refused (`src/lib/ai/safe-url.ts`). The Workspaces URLs come from env only. | Fixed |
| Oversized imports | CSV import capped at 5 MB and 20,000 rows; tracker sync URL must be https (`src/lib/tracker-sync.ts`). | Fixed |
| Bad dates turning into wrong deadlines | Date parsing needs a 4-digit year; unknown values stay blank, never `$0` (`src/lib/import.ts`; tests in `tests/parsing.test.ts`). | Fixed |

## 5. Documents

| Risk | Control | Status |
|---|---|---|
| Malware or disguised files | The real type comes from the file's first bytes against an allowlist (`src/lib/file-check.ts`); size capped by `MAX_UPLOAD_MB`; ClamAV scans every upload (`src/lib/scan.ts`, can be turned off only outside prod) and infected files are refused. ClamAV is in `docker-compose.yml`. | Fixed + Ops |
| Stored file served as a web page | Downloads use `Content-Disposition: attachment` and the stored type, with `nosniff`. | Fixed |
| Files readable in the database | Stored in Postgres as encrypted chunks; the smoke test confirmed chunks hold ciphertext. | Fixed |
| Database fills up | Storage page shows use against the 50 GB plan; duplicates are skipped by hash. | Fixed |

## 6. AI

| Risk | Control | Status |
|---|---|---|
| Federal data sent to a model that isn't approved | Model policy: with federal data only Gemini models (`^gemini-`) and `text-embedding-004/005` are allowed; prod allows only the Workspaces LLM gateway by default. Checked when a key is saved, before every call, and against the model name the gateway reports back (`src/lib/ai/policy.ts`). | Fixed |
| One shared AI key | Each user saves their own keys (text and embeddings), encrypted, shown once as the last 4 characters. | Fixed |
| Prompt injection from solicitation text | Deal text is passed as data inside delimiters; AI output is shown as a suggestion and never changes a record or sends anything by itself. | Fixed (mitigated) |
| Sending more data than needed | Prompts include only the fields the task needs; no user emails or tokens are sent. | Fixed |
| Embeddings leak content | Vectors are encrypted at rest and tagged with model and size, so a key or model change never mixes them. | Fixed |

### Controlled Unclassified Information (CUI)

Rule (team meetings, Sep to Dec): a deal or document that holds CUI is marked by a person, and the
app then keeps it inside the dashboard's encrypted database.

| Where CUI could leak | Control | Status |
|---|---|---|
| AI prompts | Any AI action on a deal marked CUI is refused; the AI tab is hidden on it; CUI deals are left out of the history the AI compares against (`src/app/actions/ai.ts`). | Fixed |
| Embeddings / search by meaning | Marking a deal or document CUI deletes its vectors, and indexing skips it (`src/lib/semantic.ts`). | Fixed |
| Google Drive copies for Gemini | CUI documents and documents on CUI deals are never copied to Drive (`src/lib/drive-sync.ts`). | Fixed |
| Google Sheet mirror | A CUI deal's title is replaced with a placeholder in the mirror. | Fixed |
| A person sends CUI to AI by mistake | A CUI warning sits above the AI tools; they stay off until the person confirms "This deal has no CUI" on that visit, and the server refuses AI requests without the confirmation. An app-wide banner and the upload form's "Contains CUI" box remind people to mark CUI. | Mitigated |
| A person forgets to mark it | The flag is on the deal form and on every document; the CUI filter lists marked deals. Marking is a human decision: the app can't detect CUI. | Ops |

## 7. Workspaces integrations

All Google features go through the N&T Workspaces Integration Actions API with the user's own
token. The app uses no Google API or Google OAuth directly.

| Risk | Control | Status |
|---|---|---|
| Emails sent to the wrong people | The Gmail digest and new-notice emails go only to the signed-in user's own address, and only if they turn them on. Hand-offs to Sales or Contracts are created as Gmail drafts the user reviews and sends; recipient lists are validated. | Fixed |
| Outcome mailbox read too widely | Only the mailbox of `OUTCOME_MAILBOX_OWNER` is searched, with a narrow query (`OUTCOME_MAIL_QUERY`); found notices are suggestions an Admin applies or dismisses. Nothing changes on a deal by itself. | Fixed |
| Calendar invites to outsiders | Deadline events are created on the user's own calendar with no attendees. | Fixed |
| Meet reviews with the wrong people | Only the deal's owners are invited, and only when a user clicks to create it. | Fixed |
| Secret fields copied to the Google Sheet mirror | The mirror is one-way and leaves out every encrypted field and token (`src/lib/sheet-mirror.ts`). Share the sheet only with people allowed to see deal data. | Fixed + Ops |
| Platform URL baked into code | Base URLs come from `WORKSPACES_ACTIONS_URL` and `WORKSPACES_LLM_URL`. | Fixed |

## 8. Chrome extension

| Risk | Control | Status |
|---|---|---|
| Extension stores portal passwords | It never sees or stores portal credentials; it reads the page the user already has open, only when they click. | Fixed |
| Extension token stolen | Token is scoped to `intake:write` and `documents:write`, lasts 90 days, is stored hashed on the server, and a new connect revokes the old one. | Fixed |
| Extension runs on other sites | It has no standing access to any site: `activeTab` lets it read only the tab the user clicks it on, and host permission covers only the dashboard URL. | Fixed |
| Portal terms of use | Confirm with the contracting office that reading pages you are signed in to, for your own work, is allowed. | Ops |

## 9. Accountability

Every sign-in, refusal, role change, import, edit, view-as and token action writes to the audit
log with who, what and when (`src/lib/audit.ts`). Audit rows hold field names and old/new values,
never tokens or keys. Admins see it at **Admin > Audit log**.

## 10. Before going live (checklist)

1. Set `NODE_ENV=production`, `AUTH_WORKSPACES=true`, `ALLOWED_EMAIL_DOMAINS`, `AUTH_SECRET` (32+ random bytes).
2. Use `ENCRYPTION_PROVIDER=aws-kms` with `KMS_KEY_ID` instead of a local master key (the app refuses to start in prod otherwise).
3. Use a `DATABASE_URL` with `sslmode=verify-full`, and a DB user that can't create other schemas.
4. Run ClamAV, the worker, and one app replica.
5. Set `WORKSPACES_ACTIONS_URL` and `WORKSPACES_LLM_URL` for your platform.
6. Invite the first Admin with `pnpm admin:invite <email> "<name>"`; never run `pnpm db:seed` against prod (it refuses).
7. Run `pnpm audit` and update dependencies before each release.

## Reporting a problem

Report a suspected security issue privately to the repository owner. Don't open a public issue.
