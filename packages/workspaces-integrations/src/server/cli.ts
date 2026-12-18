#!/usr/bin/env node
/**
 * Standalone MCP server.
 *
 *   stdio (one user, their own machine):
 *     WORKSPACES_ACTIONS_URL=... WORKSPACES_TOKEN=... workspaces-mcp --transport stdio
 *
 *   http (Streamable HTTP; each request carries the caller's own Workspaces token):
 *     WORKSPACES_ACTIONS_URL=... workspaces-mcp --transport http --port 8787
 *     -> client sends  Authorization: Bearer <their N&T Workspaces token>
 *
 * Env:
 *   WORKSPACES_ACTIONS_URL   required, the Integration Actions base URL
 *   WORKSPACES_TOKEN         stdio only: the user's token (never logged)
 *   WORKSPACES_WRITE_MODE    confirm (default) | read-only | client-approves
 *   WORKSPACES_SERVICES      optional comma list, e.g. gdrive,gdocs,gsheets
 *   WORKSPACES_AUDIT_LOG     optional path; appends redacted JSON lines
 *   HOST / PORT              http only; default 127.0.0.1:8787
 */
import { createHash } from "node:crypto";
import { appendFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { WorkspacesController } from "../controller.js";
import { createPolicy } from "../policy.js";
import type { AuditSink, ServiceId } from "../types.js";
import { createMcpServer, type WriteMode } from "./mcp.js";

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

function fail(msg: string): never {
  process.stderr.write(`workspaces-mcp: ${msg}\n`);
  process.exit(1);
}

const baseUrl = process.env.WORKSPACES_ACTIONS_URL ?? fail("WORKSPACES_ACTIONS_URL is required");
const transport = arg("transport", "stdio");
const writeMode = (process.env.WORKSPACES_WRITE_MODE ?? "confirm") as WriteMode;
if (!["confirm", "read-only", "client-approves"].includes(writeMode)) fail(`bad WORKSPACES_WRITE_MODE ${writeMode}`);
const services = process.env.WORKSPACES_SERVICES?.split(",").map((s) => s.trim()).filter(Boolean) as ServiceId[] | undefined;

const auditPath = process.env.WORKSPACES_AUDIT_LOG;
const audit: AuditSink = {
  record(e) {
    // stderr is safe for stdio MCP (stdout carries the protocol). Events are already redacted.
    if (auditPath) appendFileSync(auditPath, `${JSON.stringify(e)}\n`, { mode: 0o600 });
    else process.stderr.write(`[audit] ${e.at} ${e.tool} ${e.outcome} ${e.summary}\n`);
  },
};

const userIdFor = (token: string) => `token:${createHash("sha256").update(token).digest("hex").slice(0, 12)}`;

if (transport === "stdio") {
  const token = process.env.WORKSPACES_TOKEN ?? fail("WORKSPACES_TOKEN is required for stdio");
  const controller = new WorkspacesController({
    baseUrl,
    tokens: { getToken: async () => token },
    policy: createPolicy({ services }),
    audit,
  });
  const server = createMcpServer({
    controller,
    writeMode,
    context: () => ({ userId: userIdFor(token), actor: { kind: "ai" } }),
  });
  await server.connect(new StdioServerTransport());
} else if (transport === "http") {
  if (writeMode === "client-approves") fail("client-approves is only allowed with --transport stdio");
  const host = process.env.HOST ?? "127.0.0.1";
  const port = Number(arg("port", process.env.PORT ?? "8787"));

  const bearer = (req: IncomingMessage) => {
    const h = req.headers.authorization ?? "";
    return h.startsWith("Bearer ") ? h.slice(7).trim() : "";
  };

  const http = createServer(async (req, res) => {
    if (req.url !== "/mcp") {
      res.writeHead(req.url === "/healthz" ? 200 : 404).end(req.url === "/healthz" ? "ok" : "");
      return;
    }
    const token = bearer(req);
    if (!token) {
      res.writeHead(401, { "WWW-Authenticate": "Bearer" }).end("Missing Bearer token");
      return;
    }
    // Stateless: a fresh server + transport per request, bound to this caller's token.
    const controller = new WorkspacesController({
      baseUrl,
      tokens: { getToken: async () => token },
      policy: createPolicy({ services }),
      audit,
    });
    const server = createMcpServer({
      controller,
      writeMode,
      context: () => ({ userId: userIdFor(token), actor: { kind: "ai" } }),
    });
    const t = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => {
      void t.close();
      void server.close();
    });
    try {
      await server.connect(t);
      await t.handleRequest(req, res);
    } catch {
      if (!res.headersSent) res.writeHead(500).end("Internal error");
    }
  });
  http.listen(port, host, () => process.stderr.write(`workspaces-mcp listening on http://${host}:${port}/mcp (write mode: ${writeMode})\n`));
} else {
  fail(`unknown transport ${transport}`);
}
