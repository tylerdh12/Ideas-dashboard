import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { describe, expect, it } from "vitest";
import { WorkspacesController } from "../src/index.js";
import { createMcpServer, type WriteMode } from "../src/server/mcp.js";

const BASE = "https://workspaces.example.test/actions";

async function connect(writeMode: WriteMode, elicit?: boolean | "decline") {
  const calls: string[] = [];
  const fetchImpl = (async (url: string) => {
    calls.push(String(url));
    return new Response(JSON.stringify({ success: true, result: "ok" }), { status: 200 });
  }) as unknown as typeof fetch;
  const controller = new WorkspacesController({ baseUrl: BASE, fetch: fetchImpl, tokens: { getToken: async () => "t" } });
  const server = createMcpServer({ controller, writeMode, context: () => ({ userId: "u1" }) });
  const client = new Client({ name: "test", version: "1" }, { capabilities: elicit !== undefined ? { elicitation: {} } : {} });
  if (elicit !== undefined) {
    client.setRequestHandler(ElicitRequestSchema, async () =>
      elicit === "decline" ? { action: "decline" } : { action: "accept", content: { approve: elicit } },
    );
  }
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, calls };
}

describe("MCP server", () => {
  it("lists tools with annotations", async () => {
    const { client } = await connect("confirm");
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(46);
    const trash = tools.find((t) => t.name === "gdrive_trash")!;
    expect(trash.annotations).toMatchObject({ destructiveHint: true, readOnlyHint: false });
  });

  it("read-only mode hides write tools", async () => {
    const { client } = await connect("read-only");
    const { tools } = await client.listTools();
    expect(tools.every((t) => t.annotations?.readOnlyHint)).toBe(true);
    expect(tools.find((t) => t.name === "gmail_send")).toBeUndefined();
  });

  it("runs reads", async () => {
    const { client, calls } = await connect("confirm");
    const r = await client.callTool({ name: "gmail_search", arguments: { query: "is:unread" } });
    expect(r.isError).toBe(false);
    expect(calls[0]).toContain("/gmail/search?q=is%3Aunread");
  });

  it("refuses writes when the client cannot ask the user", async () => {
    const { client, calls } = await connect("confirm");
    const r = await client.callTool({ name: "gdrive_trash", arguments: { file_id: "F" } });
    expect(r.isError).toBe(true);
    expect(JSON.stringify(r.content)).toContain("cannot show an approval prompt");
    expect(calls).toHaveLength(0);
  });

  it("asks through elicitation and respects the answer", async () => {
    const yes = await connect("confirm", true);
    expect((await yes.client.callTool({ name: "gdrive_trash", arguments: { file_id: "F" } })).isError).toBe(false);
    expect(yes.calls).toHaveLength(1);

    const no = await connect("confirm", "decline");
    expect((await no.client.callTool({ name: "gdrive_trash", arguments: { file_id: "F" } })).isError).toBe(true);
    expect(no.calls).toHaveLength(0);
  });
});
