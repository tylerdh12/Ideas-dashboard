# Deploying

> **N&T Workspaces:** use [WORKSPACES-DEPLOY.md](WORKSPACES-DEPLOY.md). It builds from source on Verizon GitLab with one container per app; the GitHub images and three-container layout below are only for other hosts.

**Production runs only releases cut from `main`. Development runs what is on `dev`.** No other
branch is ever deployed.

## Branches

| Branch | What it is | Deploys to | Image tag |
|---|---|---|---|
| `main` | Released code. Changes only through a pull request from `dev`. Each release is a `vX.Y.Z` tag on `main`. | Production (`DB_SCHEMA=prod`) | `ghcr.io/tylerdh12/ideas-dashboard:prod` and `:vX.Y.Z`, built when the GitHub release is published |
| `dev` | Day-to-day work. Feature branches merge here. | Development (`DB_SCHEMA=dev`) | `ghcr.io/tylerdh12/ideas-dashboard:dev` |
| anything else | Work in progress | Nothing | none |

Production images are tagged with the release (`v1.0.0`, `1.0`) as well as `prod`, and dev images with
the commit (`dev-1a2b3c4`), so you can roll back by pointing the platform at an earlier tag.

## How a change reaches production

1. Work on a branch off `dev`, open a pull request into `dev`.
2. CI (`.github/workflows/ci.yml`) runs type check, lint, tests, build and a dependency audit.
3. Merging into `dev` publishes the `:dev` images. Check it on the development environment.
4. Open a pull request from `dev` into `main`. CI fails any pull request into `main` that doesn't come from `dev`.
5. Merge it. CI checks `main` again but publishes nothing yet.
6. Publish a GitHub release (**Releases > Draft a new release**) with a new tag `vX.Y.Z` on `main`
   and notes from `CHANGELOG.md`. CI refuses a tag that isn't on `main`, then publishes
   `:prod`, `:vX.Y.Z` and `:X.Y`. Production picks them up (see below).

Versioning is semantic: bump the patch for fixes, the minor for new features, the major for changes
that need people to do something (a new required setting, a data migration that can't roll back).

## One-time GitHub settings (repository owner)

These are settings, so they can't be set from code:

1. **Settings > General > Default branch: `main`.**
2. **Settings > Branches > Add rule for `main`:** require a pull request before merging, require
   status checks "Type check, lint, test, build" and "PRs into main come from dev", and block force pushes.
3. Same rule for `dev`, without the "come from dev" check.
4. **Packages:** after the first image is published, keep `ideas-dashboard` and `ideas-dashboard-tools` private, and give the
   N&T Workspaces platform a read-only token for `ghcr.io` (a fine-grained token with `read:packages`).

## N&T Workspaces containers

Create two apps on the platform, one per environment. Each runs three containers from the same tag:

| Container | Image | Command | Notes |
|---|---|---|---|
| Migrate (run once per release, before the app) | `ideas-dashboard-tools:<tag>` | `pnpm db:migrate` | Same env as the app |
| App | `ideas-dashboard:<tag>` | default | Port 3000, health check `GET /api/health` |
| Worker | `ideas-dashboard-tools:<tag>` | `pnpm worker` | One replica |

Use `<tag>` = the release (`v1.0.0`, recommended, so a deploy is deliberate) or `prod` for the
production app, and `dev` for the development app. If the platform builds
from a Git repository instead of pulling images, point production at branch `main` and development at
branch `dev`, with the `run` target of the `Dockerfile`.

Environment differences between the two apps:

| Variable | Production | Development |
|---|---|---|
| `NODE_ENV` | `production` | `production` (dev login stays off) |
| `APP_ENV` | `production` | `development` |
| `DB_SCHEMA` | `prod` | `dev` |
| `APP_URL` | production URL | development URL |
| `SHEET_MIRROR_ID` | production sheet | development sheet |
| `ENCRYPTION_PROVIDER` / `KMS_KEY_ID` | `aws-kms`, production key | `aws-kms`, separate dev key |

Everything else is in `.env.example`; the security settings are in [SECURITY.md](../SECURITY.md).

## Rolling back

Point the app (and worker) at the previous release tag, such as `v1.0.0`. Migrations only add columns and tables
in normal releases, so the previous image runs against the newer schema.
