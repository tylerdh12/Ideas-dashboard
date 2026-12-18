/**
 * One Postgres database can hold both environments in separate schemas (e.g. "dev" and "prod").
 * DB_SCHEMA picks the schema; it is applied to both the app's queries and Prisma migrations.
 * Use a separate database role per schema so dev credentials cannot read or write prod
 * (see docs/DATABASE.md for the grants).
 */
export function dbSchema() {
  const s = process.env.DB_SCHEMA ?? "public";
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(s)) throw new Error(`Invalid DB_SCHEMA "${s}"`);
  return s;
}

export function databaseUrl() {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("DATABASE_URL is not set");
  const u = new URL(raw);
  u.searchParams.set("schema", dbSchema());
  return u.toString();
}
