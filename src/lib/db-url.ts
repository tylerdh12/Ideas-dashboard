/**
 * One Postgres database can hold both environments in separate schemas (e.g. "ideas_dev" and "ideas_prod").
 * DB_SCHEMA picks the schema; it is applied to both the app's queries and Prisma migrations.
 * The app only ever reads and writes its own schema, so it can share a database with other apps
 * (see docs/DATABASE.md and docs/WORKSPACES-DEPLOY.md).
 */
export function dbSchema() {
  const s = process.env.DB_SCHEMA ?? "public";
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(s)) throw new Error(`Invalid DB_SCHEMA "${s}"`);
  return s;
}

/** Placeholder used only where nothing connects (prisma generate, next build). */
export const BUILD_PLACEHOLDER_URL = "postgresql://build:build@localhost:5432/build";

/** Any environment-like map (process.env, or a plain object in tests). */
type Env = Record<string, string | undefined>;

type Parts = { host?: string; port?: string | number; user?: string; password?: string; database?: string; sslmode?: string };

const pick = (o: Record<string, unknown>, ...keys: string[]) => {
  for (const k of keys) {
    const hit = Object.keys(o).find((x) => x.toLowerCase() === k);
    if (hit && o[hit] != null && o[hit] !== "") return String(o[hit]);
  }
  return undefined;
};

function fromObject(o: Record<string, unknown>): Parts {
  const url = pick(o, "url", "uri", "connection_string", "connectionstring", "database_url", "dsn");
  if (url && /^postgres(ql)?:\/\//.test(url)) return parseUrl(url);
  return {
    host: pick(o, "host", "hostname", "server", "address"),
    port: pick(o, "port"),
    user: pick(o, "user", "username", "usr", "login"),
    password: pick(o, "password", "pass", "pwd", "secret"),
    database: pick(o, "database", "dbname", "db", "db_name", "name"),
    sslmode: pick(o, "sslmode", "ssl_mode"),
  };
}

function parseUrl(raw: string): Parts {
  const u = new URL(raw);
  return {
    host: u.hostname, port: u.port || undefined, user: decodeURIComponent(u.username), password: decodeURIComponent(u.password),
    database: u.pathname.replace(/^\//, "") || undefined, sslmode: u.searchParams.get("sslmode") ?? undefined,
  };
}

/**
 * Reads a platform-injected credential in whatever shape it comes: a postgres:// URL, JSON, or libpq
 * "key=value" pairs. N&T Workspaces injects database credentials as CATALYST_CRED_<NAME>; some
 * platforms also split them into CATALYST_CRED_<NAME>_HOST, _PORT, _USER, _PASSWORD, _DATABASE.
 * Returns which shape was found (never the value) for the startup log.
 */
export function parseCredential(name: string, env: Env = process.env): { parts: Parts; shape: string } | null {
  const raw = env[name]?.trim();
  if (raw) {
    if (/^postgres(ql)?:\/\//.test(raw)) return { parts: parseUrl(raw), shape: "url" };
    if (raw.startsWith("{")) {
      try { return { parts: fromObject(JSON.parse(raw)), shape: "json" }; } catch { /* fall through */ }
    }
    if (/\w+\s*=/.test(raw)) {
      const o: Record<string, string> = {};
      for (const m of raw.matchAll(/(\w+)\s*=\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|[^\s;]+)/g)) o[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
      return { parts: fromObject(o), shape: "key=value" };
    }
  }
  const split = Object.fromEntries(Object.entries(env).filter(([k]) => k.startsWith(`${name}_`)).map(([k, v]) => [k.slice(name.length + 1), v]));
  if (Object.keys(split).length) return { parts: fromObject(split), shape: "split variables" };
  return null;
}

export function buildUrl(p: Parts, sslmode?: string) {
  if (!p.host || !p.user || !p.database) return null;
  const u = new URL("postgresql://localhost");
  u.hostname = p.host;
  if (p.port) u.port = String(p.port);
  u.username = encodeURIComponent(p.user);
  if (p.password) u.password = encodeURIComponent(p.password);
  u.pathname = `/${encodeURIComponent(p.database)}`;
  const mode = sslmode || p.sslmode;
  if (mode) u.searchParams.set("sslmode", mode);
  return u.toString();
}

/**
 * Makes sure DATABASE_URL is set. When it isn't, builds it from the credential named by
 * DATABASE_CREDENTIAL (e.g. CATALYST_CRED_STRATEGIC_PURSUITS), or from the only CATALYST_CRED_* there is.
 * DB_SSLMODE (default "require") is applied when the credential doesn't say.
 */
export function ensureDatabaseUrl(env: Env = process.env): { source: string; shape?: string } {
  if (env.DATABASE_URL) return { source: "DATABASE_URL" };
  const named = env.DATABASE_CREDENTIAL?.trim();
  const candidates = named ? [named.startsWith("CATALYST_CRED_") ? named : `CATALYST_CRED_${named.toUpperCase()}`]
    : [...new Set(Object.keys(env).filter((k) => k.startsWith("CATALYST_CRED_")).map((k) => k.replace(/_(HOST|PORT|USER|USERNAME|PASSWORD|DATABASE|DBNAME|DB|SSLMODE)$/i, "")))];
  if (candidates.length !== 1) return { source: candidates.length ? "ambiguous: set DATABASE_CREDENTIAL" : "none" };
  const c = parseCredential(candidates[0], env);
  if (!c) return { source: `${candidates[0]} (not found)` };
  const url = buildUrl(c.parts, c.parts.sslmode ? undefined : env.DB_SSLMODE || "require");
  if (!url) return { source: `${candidates[0]} (missing host, user or database)`, shape: c.shape };
  env.DATABASE_URL = url;
  return { source: candidates[0], shape: c.shape };
}

/**
 * The connection URL with ?schema=DB_SCHEMA. `forMigrations` is for the Prisma CLI (migrate, seed
 * setup), whose engine knows only disable/prefer/require: node-postgres modes such as no-verify and
 * verify-full become "require" there (encrypted; the app's own connections still verify as asked).
 */
export function databaseUrl(opts: { forMigrations?: boolean } = {}) {
  ensureDatabaseUrl();
  const raw = process.env.DATABASE_URL || BUILD_PLACEHOLDER_URL;
  const u = new URL(raw);
  u.searchParams.set("schema", dbSchema());
  const mode = u.searchParams.get("sslmode");
  if (opts.forMigrations && mode && !["disable", "prefer", "require"].includes(mode)) u.searchParams.set("sslmode", "require");
  return u.toString();
}

/** A URL safe to print: host, database and schema only. */
export function describeDatabase() {
  try {
    const u = new URL(process.env.DATABASE_URL || BUILD_PLACEHOLDER_URL);
    return `${u.hostname}${u.port ? `:${u.port}` : ""}/${u.pathname.slice(1)} schema=${dbSchema()} sslmode=${u.searchParams.get("sslmode") ?? "(none)"}`;
  } catch {
    return "(unparseable DATABASE_URL)";
  }
}
