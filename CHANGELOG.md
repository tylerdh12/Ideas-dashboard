# Changelog

All notable changes to the IDEAS Dashboard. Versions follow [semantic versioning](https://semver.org).
Production runs releases cut from `main` (see [docs/DEPLOY.md](docs/DEPLOY.md)).

## [1.2.0] - 2026-12-18

Runs on N&T Workspaces Manage & Deploy, built from source in the Verizon build. See
[docs/WORKSPACES-DEPLOY.md](docs/WORKSPACES-DEPLOY.md).

### Added
- `catalyst.toml` (framework Next.js). `npm install`, `npm run build`, `npm start` is the whole build and start.
- `npm start` runs everything in one container: checks settings, applies migrations to `DB_SCHEMA`, creates the
  first admin (`BOOTSTRAP_ADMIN_EMAIL`), loads fake data on dev (`SEED_DEMO_DATA`), starts the web server on `PORT`,
  and runs background jobs and the schedule (digest, Sheet reconcile, outcome mailbox) with no cron.
- Database from an injected credential: `DATABASE_CREDENTIAL=STRATEGIC_PURSUITS` reads
  `CATALYST_CRED_STRATEGIC_PURSUITS` as a URL, JSON, key=value pairs or split variables. `DB_SSLMODE` (default `require`).
- Shared-database guard: refuses the `public` schema and any schema holding another app's tables or migrations.
- npm support: `package-lock.json`, `.npmrc`, and the `effect` security override for npm.

### Changed
- `npm start` is now the full platform start; `start:web` is the bare web server.
- Dockerfile: base image is a build argument (`NODE_IMAGE`) for internal mirrors; new last stage `platform`.
- GitHub Actions and GHCR are optional; nothing in the deploy path needs them.

## [1.1.0] - 2026-12-18

Includes the fixes prepared as 1.0.1, which was not published on its own.

### Added
- **Configurable stages.** Admins add, rename, recolor, reorder and remove pipeline stages on
  Admin > Stages & reasons. Each stage counts as one of the nine categories, so reports, alerts and
  win rate keep working. Removing a stage moves its deals to a stage the admin picks, with history.
- **Editable no-bid reasons.** Admins rename, add, reorder and retire reasons. Retired reasons stay on
  old deals and in reports.
- **CUI warnings.** A daily banner on every page, a warning above the AI tools that must be confirmed
  ("This deal has no CUI") before AI runs (enforced on the server too), a "Contains CUI" box on upload,
  and a reminder in the command menu's AI question box.

### Changed
- Pipeline board, filters, stage badges, owner coverage, the "Deals by stage" chart, CSV export
  (new "Stage category" column) and the Sheet mirror use the configured stages.
- Migration `20261218200000_configurable_stages`: adds `stageKey` to deals and stage history, and
  stores no-bid reasons as text.

### Fixed
- Marking a document or a whole deal as CUI now trashes its existing Google Drive copies (with the
  acting user's Workspaces token) so Gemini in Workspace can no longer read them. Copies that can't be
  removed are flagged on the document for manual removal.
- Applying a "no bid" notice from the outcome inbox now records a real no-bid decision (reason
  "Other: From award mailbox notice", decision date, reversal flag if the deal was Pursue) instead of
  only archiving the deal.
- An older amendment captured after a newer one is recorded but no longer overwrites the newer values.
- Creating or importing an amendment whose parent isn't tracked yet creates the parent under its base
  number and records the amendment on it, as browser capture already did.
- The outcome mailbox scan no longer stops at 100 messages: when the search is full it re-runs one
  day at a time.
- Applying AI intake details locks those fields so tracker syncs and amendments don't overwrite them.

## [1.0.0] - 2026-12-18

First release of the rebuilt IDEAS Dashboard, replacing the Apps Script web app. Development data is
generated with Faker; no real deal data is included.

### Platform
- Next.js 16 (App Router), TypeScript, Tailwind 4, Prisma 7 on Postgres, with development and
  production as separate schemas in one database (`DB_SCHEMA`).
- UI built on shadcn/ui components owned in the repo (`src/components/ui`): buttons, cards, badges,
  inputs, tables, tabs, dialogs, confirm dialogs, mobile navigation sheet, command menu (Cmd/Ctrl-K)
  and toasts, in light and dark mode, keyboard and screen-reader friendly.
- Sign-in with a person's own N&T Workspaces token, invite-only, with Admin, User, Read-only and
  Developer roles. Developers can view as another user (read-only, audited, with a banner).
- Encryption at rest for sensitive fields, documents and embeddings (envelope encryption; AWS KMS in
  production), TLS to the database, strict CSP, audit log of every change. See SECURITY.md.
- CI checks every change; prod images are built only from releases on `main`, dev images from `dev`.

### Deals and pipeline
- Overview, kanban pipeline, filterable opportunity list with saved filters and CSV export, deal
  page with go/no-go scorecard, documents, notes, history, compare deals side by side.
- Intake queue for new notices with AI summaries and a suggested owner.
- Chrome extension captures the open IDEAS notice and its attachments in one click while you are
  signed in to IDEAS; no portal password is stored.
- Imports from the old tracker, with owner-name clean-up and duplicate detection by IDEAS ID.

### Team workflow (from the IDEAS team meetings, Jul to Dec 2026)
- Amendments (`-0001` style IDs) are attached to their parent deal with a list of what changed; an
  amendment that moves the due date on a no-bid flags it for re-review.
- Paired and related TSRs, including "must win together".
- Standard no-bid reasons (required for a no-bid), pursue rationale, reversal tracking.
- Tasks per deal with owner and due date, a Tasks page, and a next-action column on the list.
- Internal due and legal review dates alongside the proposal due date.
- Sales hand-off: Gmail drafts from Admin-edited templates, sales acknowledgment and decline reasons.
- CRM Opportunity ID and engagement script ID on each deal, with a "missing Opportunity ID" filter.
- Solicitation phase (RFI, Draft, Final, ...) shown separately from our stage; stages grouped into
  the proposal team's phases.
- Bid folders and templates created in Drive when a deal is pursued.
- Outcome inbox: award, loss and cancellation notices found in a shared mailbox, applied by an Admin.
- In-app notifications and an opt-in email when a new notice arrives.
- CUI marking on deals and documents, which keeps them out of AI, embeddings, Drive and the Sheet mirror.
- Year-end closeout filter.

### Alerts and reports
- Alerts for due and overdue deals, internal and legal dates, late tasks, stale deals with limits per
  stage set by an Admin, unanswered sales hand-offs, chasing awards and overloaded people; optional
  daily digest from your own Gmail.
- Analytics: daily and weekly volume, coverage by owner, agencies, win/loss reasons and who beat us,
  bid vs no-bid and why, a leadership view of intake lag and undecided deals, and locations.
  Risk & value view and export to Google Slides.

### AI (Gemini only, each person's own keys)
- Deal brief, go/no-go with odds against past wins, risks, capture outline, agency/location/owner
  suggestions, search by meaning and similar past deals, all through the Workspaces LLM gateway.

### Google Workspace (through the Workspaces integrations API only)
- Per-deal Drive folders with Google Doc copies for Gemini, deadlines on your calendar, Meet reviews
  with deal owners, Gemini meeting notes into the deal, and a live one-way Google Sheet mirror.

[1.0.0]: https://github.com/tylerdh12/Ideas-dashboard/releases/tag/v1.0.0
