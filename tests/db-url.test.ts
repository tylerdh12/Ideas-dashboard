import { describe, expect, it } from "vitest";
import { ensureDatabaseUrl, parseCredential } from "../src/lib/db-url";

const N = "CATALYST_CRED_STRATEGIC_PURSUITS";

describe("injected database credentials", () => {
  it("reads a URL, JSON, key=value and split variables", () => {
    expect(parseCredential(N, { [N]: "postgresql://u:p%40ss@h:5433/db?sslmode=verify-full" })?.parts).toMatchObject({ host: "h", port: "5433", user: "u", password: "p@ss", database: "db", sslmode: "verify-full" });
    expect(parseCredential(N, { [N]: '{"hostname":"h","port":5432,"username":"u","password":"p","dbname":"db"}' })).toMatchObject({ shape: "json", parts: { host: "h", user: "u", database: "db" } });
    expect(parseCredential(N, { [N]: "host=h port=5432 user=u password='a b' dbname=db" })).toMatchObject({ shape: "key=value", parts: { password: "a b", database: "db" } });
    expect(parseCredential(N, { [`${N}_HOST`]: "h", [`${N}_USER`]: "u", [`${N}_PASSWORD`]: "p", [`${N}_DATABASE`]: "db" })).toMatchObject({ shape: "split variables" });
  });

  it("builds DATABASE_URL with TLS by default and keeps an explicit DATABASE_URL", () => {
    const env: NodeJS.ProcessEnv = { DATABASE_CREDENTIAL: "STRATEGIC_PURSUITS", [N]: '{"host":"h","user":"u","password":"p/w","database":"db"}' };
    expect(ensureDatabaseUrl(env)).toEqual({ source: N, shape: "json" });
    expect(env.DATABASE_URL).toBe("postgresql://u:p%2Fw@h/db?sslmode=require");
    const set: NodeJS.ProcessEnv = { DATABASE_URL: "postgresql://x@y/z", [N]: "postgresql://u@h/db" };
    expect(ensureDatabaseUrl(set).source).toBe("DATABASE_URL");
    expect(set.DATABASE_URL).toBe("postgresql://x@y/z");
  });

  it("needs a choice when several credentials are injected", () => {
    const env: NodeJS.ProcessEnv = { CATALYST_CRED_A: "postgresql://u@h/a", CATALYST_CRED_B: "postgresql://u@h/b" };
    expect(ensureDatabaseUrl(env).source).toMatch(/ambiguous/);
    expect(env.DATABASE_URL).toBeUndefined();
  });
});
