/**
 * One-container start for hosting platforms that run a single image with no shell, no cron and no
 * second "worker" service, such as N&T Workspaces "Manage & Deploy".
 *
 *   npm start   (or pnpm start; the container image runs the same thing)
 *
 * In order:
 *  1. Applies database migrations to DB_SCHEMA (skip with MIGRATE_ON_START=false).
 *  2. Optionally makes the first admin (BOOTSTRAP_ADMIN_EMAIL), only while no admin exists.
 *  3. Optionally loads Faker demo data into an empty non-production schema (SEED_DEMO_DATA=true).
 *  4. Starts the web server on PORT.
 *  5. Runs background jobs and the schedule (digest, Sheet reconcile, outcome mailbox) in-process
 *     (turn off with RUN_WORKER=false if a separate worker runs). Safe with several replicas:
 *     jobs are claimed with SKIP LOCKED and each scheduled run is claimed once in the database.
 */
import "dotenv/config";
import { spawn, spawnSync } from "node:child_process";
import { delimiter, resolve } from "node:path";
import { cpSync, existsSync, readdirSync } from "node:fs";
import { describeDatabase, ensureDatabaseUrl } from "../src/lib/db-url";

const on = (v: string | undefined, dflt: boolean) => (v == null || v === "" ? dflt : v === "true" || v === "1");
/** Local CLIs, called directly so the container needs no pnpm/corepack download at runtime. */
const bin = (name: string) => `node_modules/.bin/${name}`;
const log = (m: string) => console.log(`[platform] ${m}`);
// Child commands (prisma, its seed's tsx) resolve from the app's own node_modules, as under npm/pnpm run.
process.env.PATH = `${resolve("node_modules/.bin")}${delimiter}${process.env.PATH ?? ""}`;

function run(cmd: string, args: string[]) {
  const r = spawnSync(cmd, args, { stdio: "inherit", env: process.env });
  return r.status === 0;
}

/**
 * Shared databases (such as strategic-pursuits) hold other apps' tables. This app only ever uses the one
 * schema named by DB_SCHEMA, and refuses to start rather than touch a schema it doesn't own.
 */
async function checkDatabase() {
  const found = ensureDatabaseUrl();
  if (!process.env.DATABASE_URL) {
    console.error(`[platform] no database: set DATABASE_URL, or inject a credential and set DATABASE_CREDENTIAL (looked at: ${found.source})`);
    process.exit(1);
  }
  // Check every setting now (TLS, encryption, sign-in), before anything touches the database.
  await import("../src/lib/env");
  log(`database from ${found.source}${found.shape ? ` (${found.shape})` : ""}: ${describeDatabase()}`);

  const schema = process.env.DB_SCHEMA;
  if ((!schema || schema === "public") && process.env.DB_ALLOW_PUBLIC_SCHEMA !== "true") {
    console.error("[platform] set DB_SCHEMA to this app's own schema (e.g. ideas_dev or ideas_prod). The public schema of a shared database belongs to everyone, so the app won't use it.");
    process.exit(1);
  }

  const { rawDb } = await import("../src/lib/db");
  const s = schema ?? "public";
  const tables = await rawDb.$queryRawUnsafe<{ table_name: string }[]>(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = $1", s);
  if (!tables.length) { log(`schema ${s} is new or empty; migrations will create it`); return; }
  if (!tables.some((t) => t.table_name === "_prisma_migrations")) {
    console.error(`[platform] schema ${s} already holds ${tables.length} table(s) that this app didn't create. Pick another DB_SCHEMA; the app will not write into another app's schema.`);
    process.exit(1);
  }
  const ours = new Set(readdirSync("prisma/migrations", { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name));
  const applied = await rawDb.$queryRawUnsafe<{ migration_name: string }[]>(`SELECT migration_name FROM "${s}"."_prisma_migrations"`);
  const foreign = applied.filter((m) => !ours.has(m.migration_name));
  if (foreign.length) {
    console.error(`[platform] schema ${s} has ${foreign.length} migration(s) from another app (e.g. ${foreign[0].migration_name}). Pick another DB_SCHEMA.`);
    process.exit(1);
  }
}

async function bootstrap() {
  await checkDatabase();
  if (on(process.env.MIGRATE_ON_START, true)) {
    log(`applying migrations to schema ${process.env.DB_SCHEMA ?? "public"}`);
    if (!run(bin("prisma"), ["migrate", "deploy"])) { console.error("[platform] migrations failed; not starting"); process.exit(1); }
  }
  const { db } = await import("../src/lib/db");
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  if (email) {
    const admins = await db.user.count({ where: { role: { in: ["ADMIN", "DEVELOPER"] }, active: true } });
    if (!admins) {
      const { audit } = await import("../src/lib/audit");
      const role = process.env.BOOTSTRAP_ADMIN_ROLE === "DEVELOPER" ? "DEVELOPER" : "ADMIN";
      const u = await db.user.upsert({ where: { email }, update: { role, active: true }, create: { email, name: process.env.BOOTSTRAP_ADMIN_NAME || null, role, active: true } });
      await audit({ actorId: null, action: "user.bootstrap_admin", entityType: "User", entityId: u.id, summary: `First ${role.toLowerCase()} created at startup` });
      log(`first ${role.toLowerCase()} created; they can sign in with their Workspaces token`);
    }
  }
  if (on(process.env.SEED_DEMO_DATA, false)) {
    const prod = process.env.APP_ENV === "production";
    if (prod) log("SEED_DEMO_DATA ignored: never seeds APP_ENV=production");
    else if ((await db.opportunity.count()) === 0) {
      log("loading Faker demo data into the empty schema");
      // The seed refuses NODE_ENV=production; this is a dev deploy (APP_ENV checked above, schema name checked by the seed).
      spawnSync(bin("prisma"), ["db", "seed"], { stdio: "inherit", env: { ...process.env, NODE_ENV: "development" } });
    }
  }
}

function startWeb() {
  const port = process.env.PORT || "3000";
  log(`starting web on port ${port}`);
  // `next build` makes a standalone server; it serves static files only once they are copied next to it.
  const standalone = existsSync(".next/standalone/server.js");
  if (standalone && !existsSync(".next/standalone/.next/static") && existsSync(".next/static")) {
    cpSync(".next/static", ".next/standalone/.next/static", { recursive: true });
    if (existsSync("public")) cpSync("public", ".next/standalone/public", { recursive: true });
  }
  const child = standalone
    ? spawn("node", [".next/standalone/server.js"], { stdio: "inherit", env: { ...process.env, PORT: port, HOSTNAME: process.env.HOSTNAME || "0.0.0.0" } })
    : spawn(bin("next"), ["start", "-p", port, "-H", process.env.HOSTNAME || "0.0.0.0"], { stdio: "inherit", env: process.env });
  child.on("exit", (code) => { log(`web exited (${code})`); process.exit(code ?? 1); });
  return child;
}

/** Local wall-clock parts in APP_TIMEZONE, for "7 AM on weekdays" style schedules. */
function localNow(tz: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false, weekday: "short" }).formatToParts(new Date()).map((p) => [p.type, p.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) % 24, weekday: parts.weekday as string };
}

async function worker(stop: () => boolean) {
  const { runDueJobs, enqueue } = await import("../src/lib/jobs");
  await import("../src/lib/sheet-mirror");
  await import("../src/lib/drive-sync");
  await import("../src/lib/semantic");
  const { scanOutcomeMailbox } = await import("../src/lib/workflow-jobs");
  const { sendDigests } = await import("../src/lib/digest");
  const { db } = await import("../src/lib/db");
  const tz = process.env.APP_TIMEZONE || "America/New_York";
  const digestHour = Number(process.env.DIGEST_HOUR ?? 7);
  const outcomeEveryH = Number(process.env.OUTCOME_SCAN_HOURS ?? 4);

  /** Runs `fn` once per key across all replicas: the first to create the marker wins. */
  const once = async (key: string, fn: () => Promise<unknown>) => {
    try { await db.counter.create({ data: { key: `schedule:${key}`, value: 1 } }); } catch { return; }
    try { log(`scheduled ${key}`); await fn(); } catch (e) { console.error(`[platform] ${key} failed`, (e as Error).message); }
  };

  log(`worker and schedule running (timezone ${tz})`);
  while (!stop()) {
    try {
      const r = await runDueJobs(25);
      if (r.ok || r.failed) log(`jobs: ${r.ok} ok, ${r.failed} failed`);
      const t = localNow(tz);
      const weekday = !["Sat", "Sun"].includes(t.weekday);
      if (weekday && t.hour === digestHour) await once(`digest:${t.day}`, sendDigests);
      if (t.hour === 2) await once(`reconcile:${t.day}`, () => enqueue("sheet.reconcile", {}, "sheet:reconcile"));
      if (outcomeEveryH > 0 && t.hour % outcomeEveryH === 0) await once(`outcomes:${t.day}:${t.hour}`, scanOutcomeMailbox);
    } catch (e) {
      console.error("[platform] worker loop error", (e as Error).message);
    }
    await new Promise((res) => setTimeout(res, 5_000));
  }
}

async function main() {
  await bootstrap();
  const web = startWeb();
  // Never leave the web server running without its parent (it would hold the port on a restart).
  process.on("exit", () => web.kill("SIGTERM"));
  let stopping = false;
  const stop = () => { stopping = true; web.kill("SIGTERM"); };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  if (on(process.env.RUN_WORKER, true)) await worker(() => stopping);
}

main().catch((e) => { console.error("[platform] failed to start", e); process.exit(1); });
