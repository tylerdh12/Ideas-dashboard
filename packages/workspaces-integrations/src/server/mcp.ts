/**
 * MCP server over the controller. Any MCP client (Claude Desktop/Code, Cursor,
 * VS Code, OpenAI Agents SDK, Gemini CLI, LangChain MCP adapters, ...) can use it.
 *
 * Unlike pointing a client straight at the upstream N&T Workspaces MCP server,
 * every call here goes through the controller's validation, policy,
 * confirmation and audit trail.
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import type { WorkspacesController } from "../controller.js";
import { inputSchema } from "../schema.js";
import type { CallContext, PendingAction, ToolDefinition } from "../types.js";

export type WriteMode =
  /** Ask the human through MCP elicitation; refuse when the client cannot ask. (Default) */
  | "confirm"
  /** Refuse anything that is not read-only. */
  | "read-only"
  /**
   * Skip the server-side prompt and rely on the MCP client's own per-call
   * approval (e.g. Claude Code's permission prompt). Only for a single user on
   * their own machine; never for a shared server.
   */
  | "client-approves";

export interface McpServerOptions {
  controller: WorkspacesController;
  /** Builds the call context (who is calling) for each request. */
  context: (extra: { authInfo?: unknown; sessionId?: string }) => CallContext;
  writeMode?: WriteMode;
  name?: string;
  version?: string;
}

export function createMcpServer(opts: McpServerOptions): Server {
  const writeMode = opts.writeMode ?? "confirm";
  const server = new Server(
    { name: opts.name ?? "ideas-workspaces", version: opts.version ?? "0.1.0" },
    {
      capabilities: { tools: {} },
      instructions:
        "Google Workspace tools (Drive, Docs, Sheets, Slides, Gmail, Calendar, Meet, Gemini meeting notes) for the signed-in user. " +
        "Find file IDs with gdrive_search. Call gsheets_info before reading a sheet. Times are ISO 8601 with a timezone offset. " +
        "Actions that send, share, change or delete need the user's approval; prefer gmail_draft over gmail_send unless the user approved the exact text.",
    },
  );

  const visible = (): ToolDefinition[] =>
    opts.controller.listTools().filter((t) => writeMode !== "read-only" || t.risk === "read");

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: visible().map((t) => ({
      name: t.name,
      title: t.title,
      description: t.description,
      inputSchema: inputSchema(t) as unknown as { type: "object"; [k: string]: unknown },
      annotations: {
        title: t.title,
        readOnlyHint: t.risk === "read",
        destructiveHint: t.risk === "destructive",
        idempotentHint: t.risk === "read",
        openWorldHint: t.risk === "external",
      },
    })),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (req, extra) => {
    const name = req.params.name;
    const tool = visible().find((t) => t.name === name);
    if (!tool) {
      return { isError: true, content: [{ type: "text", text: `Unknown or unavailable tool "${name}".` }] };
    }
    const ctx = opts.context({ authInfo: extra.authInfo, sessionId: extra.sessionId });

    const confirm =
      writeMode === "client-approves"
        ? async () => true
        : async (action: PendingAction): Promise<boolean> => {
            const caps = server.getClientCapabilities();
            if (!caps?.elicitation) return false;
            const res = await server.elicitInput({
              message: `Approve this ${action.risk} action?\n\n${action.summary}`,
              requestedSchema: {
                type: "object",
                properties: { approve: { type: "boolean", title: "Approve", description: action.summary } },
                required: ["approve"],
              },
            });
            return res.action === "accept" && res.content?.approve === true;
          };

    const result = await opts.controller.execute(name, req.params.arguments ?? {}, ctx, { confirm });
    if (result.status === "denied" && writeMode === "confirm" && tool.risk !== "read" && !server.getClientCapabilities()?.elicitation) {
      return {
        isError: true,
        content: [
          {
            type: "text",
            text: `${name} changes data and this MCP client cannot show an approval prompt, so it was not run. Ask the user to do it in the IDEAS Dashboard, or run the server with WORKSPACES_WRITE_MODE=client-approves on their own machine.`,
          },
        ],
      };
    }
    const isError = result.status === "error" || result.status === "denied";
    return {
      isError,
      content: [{ type: "text", text: JSON.stringify(result.status === "ok" ? result.data : result, null, 2) }],
      ...(result.status === "ok" && result.data && typeof result.data === "object" && !Array.isArray(result.data)
        ? { structuredContent: result.data as Record<string, unknown> }
        : {}),
    };
  });

  return server;
}
