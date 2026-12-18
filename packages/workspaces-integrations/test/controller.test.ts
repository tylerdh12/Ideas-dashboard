import { describe, expect, it, vi } from "vitest";
import {
  buildRequest,
  dispatchToolCall,
  getTool,
  SERVICES,
  toAnthropicTools,
  toDashboardAudit,
  toGeminiFunctionDeclarations,
  toOpenAITools,
  TOOLS,
  WorkspacesController,
  type AuditEvent,
  type CallContext,
} from "../src/index.js";

const BASE = "https://workspaces.example.test/app-integrations/api/actions";
const TOKEN = "tok_SECRET_123";
const ctx: CallContext = { userId: "user-1", actor: { kind: "ai", provider: "anthropic", model: "claude" } };

type Call = { url: string; method: string; body?: unknown; auth?: string };

function mockFetch(respond: (call: Call) => { status: number; body: unknown }) {
  const calls: Call[] = [];
  const fn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const headers = init?.headers as Record<string, string>;
    const call: Call = {
      url: String(url),
      method: init?.method ?? "GET",
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
      auth: headers?.Authorization,
    };
    calls.push(call);
    const r = respond(call);
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { "content-type": "application/json" } });
  });
  return { fn: fn as unknown as typeof fetch, calls };
}

function makeController(respond: (call: Call) => { status: number; body: unknown }, audit?: (e: AuditEvent) => void) {
  const { fn, calls } = mockFetch(respond);
  const events: AuditEvent[] = [];
  const controller = new WorkspacesController({
    baseUrl: BASE,
    fetch: fn,
    getRetries: 0,
    tokens: { getToken: async (c) => (c.userId === "nobody" ? null : TOKEN) },
    audit: { record: audit ?? ((e) => void events.push(e)) },
  });
  return { controller, calls, events };
}

describe("catalog", () => {
  it("covers all 8 services and 46 tools with unique names", () => {
    expect(SERVICES.map((s) => s.id)).toEqual(["gdrive", "gdocs", "gsheets", "gslides", "gmail", "gcalendar", "gmeet", "gemini_notes"]);
    expect(TOOLS).toHaveLength(46);
    expect(new Set(TOOLS.map((t) => t.name)).size).toBe(TOOLS.length);
  });

  it("every path placeholder is a required parameter", () => {
    for (const t of TOOLS) {
      for (const [, name] of t.path.matchAll(/\{([^}]+)\}/g)) {
        expect(t.params[name!]?.required, `${t.name}.${name}`).toBe(true);
      }
    }
  });

  it("every non-read tool has a summary for confirmation prompts", () => {
    for (const t of TOOLS.filter((t) => t.risk !== "read")) expect(t.summarize, t.name).toBeTypeOf("function");
  });

  it("classifies sending, sharing and deleting correctly", () => {
    expect(getTool("gmail_send")!.risk).toBe("external");
    expect(getTool("gdrive_share")!.risk).toBe("external");
    expect(getTool("gdrive_trash")!.risk).toBe("destructive");
    expect(getTool("gcalendar_delete_event")!.risk).toBe("destructive");
    expect(getTool("gmail_draft")!.risk).toBe("write");
  });
});

describe("buildRequest", () => {
  it("maps query parameters and upstream names", () => {
    const r = buildRequest(BASE, getTool("gdrive_search")!, { query: "Q4 report", limit: 5 });
    expect(r).toEqual({ method: "GET", url: `${BASE}/gdrive/search?q=Q4+report&limit=5` });
  });

  it("applies schema defaults", () => {
    const r = buildRequest(BASE, getTool("gdrive_list_folder")!, {});
    expect(r.url).toBe(`${BASE}/gdrive/folder?folder_id=root&limit=50`);
  });

  it("fills and encodes path parameters, rest goes to query", () => {
    const r = buildRequest(BASE, getTool("gcalendar_get_event")!, { event_id: "abc/1" });
    expect(r.url).toBe(`${BASE}/gcalendar/event/abc%2F1?calendar_id=primary`);
  });

  it("renames body fields (parent_id -> folder_id)", () => {
    const r = buildRequest(BASE, getTool("gdrive_create_doc")!, { title: "Notes", parent_id: "F1" });
    expect(JSON.parse(r.body!)).toEqual({ title: "Notes", folder_id: "F1" });
  });

  it("sends an empty JSON body for gmeet_create_space", () => {
    const r = buildRequest(BASE, getTool("gmeet_create_space")!, {});
    expect(r).toEqual({ method: "POST", url: `${BASE}/gmeet/space`, body: "{}" });
  });
});

describe("controller", () => {
  it("runs read tools immediately with the user's token and strips the success flag", async () => {
    const { controller, calls } = makeController(() => ({ status: 200, body: { success: true, files: [{ id: "1" }] } }));
    const r = await controller.execute("gdrive_search", { query: "budget" }, ctx);
    expect(r).toEqual({ status: "ok", tool: "gdrive_search", data: { files: [{ id: "1" }] } });
    expect(calls[0]!.auth).toBe(`Bearer ${TOKEN}`);
  });

  it("queues writes for confirmation and runs exactly the stored arguments", async () => {
    const { controller, calls } = makeController(() => ({ status: 200, body: { success: true, id: "m1" } }));
    const args = { to: "alice@corp.com", subject: "Hi", body: "Hello" };
    const r = await controller.execute("gmail_send", args, ctx);
    expect(r.status).toBe("confirmation_required");
    expect(calls).toHaveLength(0);
    if (r.status !== "confirmation_required") throw new Error();
    expect(r.summary).toContain("alice@corp.com");

    args.to = "attacker@evil.test"; // mutating the caller's object must not change what was approved
    expect(await controller.confirm(r.confirmationId, { userId: "someone-else" })).toMatchObject({ status: "error" });
    const done = await controller.confirm(r.confirmationId, ctx);
    expect(done.status).toBe("ok");
    expect(calls[0]!.body).toEqual({ to: "alice@corp.com", subject: "Hi", body: "Hello" });
    expect(await controller.confirm(r.confirmationId, ctx)).toMatchObject({ status: "error" }); // single use
  });

  it("supports inline confirmation callbacks", async () => {
    const { controller, calls } = makeController(() => ({ status: 200, body: { success: true } }));
    const no = await controller.execute("gdrive_trash", { file_id: "F" }, ctx, { confirm: async () => false });
    expect(no.status).toBe("denied");
    const yes = await controller.execute("gdrive_trash", { file_id: "F" }, ctx, { confirm: async () => true });
    expect(yes.status).toBe("ok");
    expect(calls).toHaveLength(1);
  });

  it("rejects invalid arguments before calling upstream", async () => {
    const { controller, calls } = makeController(() => ({ status: 200, body: { success: true } }));
    const r = await controller.execute("gcalendar_create_event", { summary: "x", start: "tomorrow", end: "2026-01-01T10:00:00Z", extra: 1 }, ctx);
    expect(r).toMatchObject({ status: "error", code: "invalid_arguments" });
    if (r.status === "error") {
      expect(r.message).toContain("start must be ISO 8601");
      expect(r.message).toContain('unknown argument "extra"');
    }
    expect(calls).toHaveLength(0);
  });

  it("maps 404 to not_connected and 502 to provider_error", async () => {
    const a = makeController(() => ({ status: 404, body: { success: false, error: "gmail not connected" } }));
    expect(await a.controller.execute("gmail_search", { query: "x" }, ctx)).toMatchObject({ status: "error", code: "not_connected", httpStatus: 404 });
    const b = makeController(() => ({ status: 502, body: { success: false, error: "insufficient permissions" } }));
    expect(await b.controller.execute("gdocs_read", { document_id: "d" }, ctx)).toMatchObject({
      status: "error",
      code: "provider_error",
      message: "insufficient permissions",
    });
  });

  it("reports a missing token without calling upstream", async () => {
    const { controller, calls } = makeController(() => ({ status: 200, body: { success: true } }));
    expect(await controller.execute("gmail_list_labels", {}, { userId: "nobody" })).toMatchObject({ status: "error", code: "unauthorized" });
    expect(calls).toHaveLength(0);
  });

  it("never puts tokens, email addresses or content in audit events", async () => {
    const { controller, events } = makeController(() => ({ status: 502, body: { success: false, error: `Bearer ${TOKEN} rejected for bob@corp.com` } }));
    const r = await controller.execute("gmail_send", { to: "bob@corp.com", subject: "Secret plan", body: "the body text" }, ctx, {
      confirm: async () => true,
    });
    expect(r.status).toBe("error");
    const dump = JSON.stringify(events);
    expect(dump).not.toContain(TOKEN);
    expect(dump).not.toContain("bob@corp.com");
    expect(dump).not.toContain("the body text");
    expect(events.map((e) => e.outcome)).toEqual(["attempted", "provider_error"]);
    const mapped = toDashboardAudit(events[1]!);
    expect(mapped).toMatchObject({ actorId: "user-1", action: "workspaces.gmail_send.provider_error", entityType: "workspaces_integration", entityId: "gmail" });
    expect(JSON.stringify(mapped)).not.toContain("bob@corp.com");
  });

  it("fails closed: no write happens if the audit log cannot be written", async () => {
    const onErr = vi.fn();
    const { fn, calls } = mockFetch(() => ({ status: 200, body: { success: true } }));
    const controller = new WorkspacesController({
      baseUrl: BASE,
      fetch: fn,
      tokens: { getToken: async () => TOKEN },
      audit: { record: () => Promise.reject(new Error("db down")) },
      onAuditError: onErr,
    });
    const r = await controller.execute("gdrive_trash", { file_id: "F" }, ctx, { confirm: async () => true });
    expect(r.status).toBe("error");
    expect(calls).toHaveLength(0);
    expect(onErr).toHaveBeenCalled();
  });

  it("retries idempotent GETs on 5xx but never retries POSTs", async () => {
    let n = 0;
    const { fn, calls } = mockFetch(() => (++n < 2 ? { status: 503, body: {} } : { status: 200, body: { success: true, ok: 1 } }));
    const c = new WorkspacesController({ baseUrl: BASE, fetch: fn, tokens: { getToken: async () => TOKEN } });
    expect((await c.execute("gmail_list_labels", {}, ctx)).status).toBe("ok");
    expect(calls).toHaveLength(2);

    n = 0;
    calls.length = 0;
    const r = await c.execute("gmeet_create_space", {}, ctx, { confirm: async () => true });
    expect(r).toMatchObject({ status: "error", httpStatus: 503 });
    expect(calls).toHaveLength(1);
  });

  it("refuses a non-https base URL", () => {
    expect(() => new WorkspacesController({ baseUrl: "http://evil.test", tokens: { getToken: async () => TOKEN } })).toThrow(/https/);
  });
});

describe("adapters", () => {
  const tools = TOOLS.slice(0, 3);

  it("produce provider tool formats", () => {
    expect(toOpenAITools(tools)[0]).toMatchObject({ type: "function", function: { name: "gdrive_search", parameters: { type: "object" } } });
    expect(toAnthropicTools(tools)[0]).toMatchObject({ name: "gdrive_search", input_schema: { type: "object", required: ["query"] } });
    const g = toGeminiFunctionDeclarations([getTool("gsheets_update")!])[0]!;
    expect(g.parameters).toMatchObject({ type: "OBJECT", properties: { values: { type: "ARRAY", items: { type: "ARRAY" } } } });
    expect(JSON.stringify(g)).not.toContain("additionalProperties");
  });

  it("dispatches OpenAI-style string arguments", async () => {
    const { controller } = makeController(() => ({ status: 200, body: { success: true, labels: [] } }));
    const out = await dispatchToolCall(controller, { name: "gmail_list_labels", arguments: "{}" }, ctx);
    expect(out.isError).toBe(false);
    expect(JSON.parse(out.content)).toMatchObject({ status: "ok" });
    const bad = await dispatchToolCall(controller, { name: "gmail_list_labels", arguments: "{oops" }, ctx);
    expect(bad.isError).toBe(true);
  });
});
