# IDEAS Dashboard

A deal tracker for DITCO IDEAS / DISA EIS solicitations: capture notices from IDEAS with one click, decide pursue or pass with a scorecard, keep every document and note in one place, and report on win/loss and who is covering what.

Rebuilt from the original Google Apps Script dashboard on a real stack:
Next.js 16 (App Router) · TypeScript · Tailwind 4 · Prisma 7 · PostgreSQL · Auth.js · Recharts.
Runs on N&T Workspaces and uses only the N&T Workspaces APIs for Google services and AI.

## What it does

| Area | Highlights |
| --- | --- |
| Capture | Chrome extension saves the open IDEAS notice and its attachments in one click, while you are signed in to IDEAS. No IDEAS password is ever stored. |
| Intake queue | New notices wait here with an AI summary, "looks like past wins/losses" flags and a suggested owner. Keep or pass in one click. |
| Deal page | Details, go/no-go scorecard with rationale, documents (encrypted), notes, AI tools, full history. |
| Team workflow | Amendments kept with their parent deal, paired/related TSRs, standard no-bid reasons, tasks with owners and dates, internal and legal due dates, sales hand-off emails and acknowledgment, CRM Opportunity and engagement script IDs, CUI marking, win/loss read from the award mailbox. See [docs/OPERATIONS.md](docs/OPERATIONS.md). |
| Pipeline | Drag-and-drop kanban across New → Under Review → Strategy → Pursuing → Bid Prep → Submitted → Won/Lost/Archived. |
| Alerts | Overdue, due soon and unowned, stale deals (limits per stage set by an Admin), late tasks, sales not answering, overloaded people. Optional daily email digest from your own Gmail. |
| Reports | Analytics (daily/weekly volume, coverage, agencies, win/loss reasons, who beat us, bid vs no-bid and why, leadership lag view, locations), Risk & value, Compare deals side by side, export to Google Slides. |
| AI | Deal brief, go/no-go with odds against past wins, risks, capture outline, Search by meaning, similar past deals. Gemini only, each person's own keys. |
| Google Workspace | Per-deal Drive folder with Google Doc copies for Gemini, deadlines on your calendar, Meet reviews, Gemini meeting notes into the deal, and a live one-way Google Sheet mirror. |
| Admin | Invite-only users, roles, team and owner-name mapping, CSV/tracker import, storage and job health, audit log, developer "view as". |

## Roles

| Role (shown as) | Can |
| --- | --- |
| Read-only (`VIEWER`) | See everything, change nothing. |
| User (`EDITOR`) | Work deals: capture, edit, score, upload, notes, AI tools. |
| Admin (`ADMIN`) | Everything above plus users and invitations, team, imports, audit log, storage. Only admins invite. |
| Developer (`DEVELOPER`) | Everything an admin can, plus **View as** any user (read-only, banner, audited). Only a developer can grant Developer. |

## Quick start (development)

```bash
pnpm install
cp .env.example .env            # set APP_ENCRYPTION_KEY and AUTH_SECRET (openssl rand -base64 32)
# Postgres 16 running locally, then:
DB_SCHEMA=dev pnpm db:migrate
DB_SCHEMA=dev pnpm db:seed      # 300 fake deals from Faker; refuses to run against prod
pnpm dev                        # http://localhost:3000, dev login: dev@, admin@, user@, readonly@example.com
pnpm worker                     # background jobs (sheet mirror, Drive copies, search indexing)
```

Checks: `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`.

## Production

**N&T Workspaces:** follow [docs/WORKSPACES-DEPLOY.md](docs/WORKSPACES-DEPLOY.md). It builds from source on the platform and uses the strategic-pursuits database (schemas `ideas_dev` and `ideas_prod`).

Production deploys from `main` only, and development from `dev`. Changes reach `main` through a pull request from `dev`. See [docs/DEPLOY.md](docs/DEPLOY.md).


1. One Postgres database, schema `prod` (dev lives in schema `dev`), separate DB roles, TLS required. See [docs/DATABASE.md](docs/DATABASE.md).
2. Set the production env (see `.env.example`). The app refuses to start with unsafe settings: KMS encryption, TLS, Workspaces sign-in, virus scanning, no dev login.
3. `pnpm db:migrate` then run the web container and one `pnpm worker` (see `Dockerfile` / `docker-compose.yml`).
4. Schedule `POST /api/cron/jobs` every minute (or run the worker), `/api/cron/digest` daily, `/api/cron/reconcile` nightly, `/api/cron/outcomes` a few times a day, with `Authorization: Bearer $CRON_TOKEN`.
5. Invite the first Admin once: `pnpm admin:invite person@agency.example "Their Name"`. After that, admins invite everyone else in the app.
6. Build and roll out the extension: [docs/EXTENSION.md](docs/EXTENSION.md).

More: [SECURITY.md](SECURITY.md) · [docs/WORKSPACES.md](docs/WORKSPACES.md) · [docs/AI.md](docs/AI.md) · [docs/DATABASE.md](docs/DATABASE.md) · [docs/EXTENSION.md](docs/EXTENSION.md)

## Data rules

- No real deal or employee data is ever committed. Seed data is Faker only, with `example.com` emails, and the seed refuses to run outside development.
- The database is the source of truth. The Google Sheet is a read-only mirror.
