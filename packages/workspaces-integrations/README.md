# @ideas/workspaces-integrations

Provider-agnostic controller and MCP server for the N&T Workspaces Google Workspace integrations (Drive, Docs, Sheets, Slides, Gmail, Calendar, Meet, Gemini Notes): 46 tools, one safety layer, any model.

- Full documentation and endpoint reference: [`docs/integrations/workspaces/`](../../docs/integrations/workspaces/README.md)
- Standalone package with its own toolchain: run `pnpm install --ignore-workspace` here first.
- `pnpm test` runs the suite against a mock API (no network, no token).
- `pnpm gen:docs` regenerates the reference, `openapi.json` and `tools.json` from `src/catalog/`.
- `pnpm build` then `node dist/server/cli.js --transport stdio|http` runs the MCP server. See `.env.example`.

```ts
import { WorkspacesController, toOpenAITools, dispatchToolCall } from "@ideas/workspaces-integrations";

const ws = new WorkspacesController({
  baseUrl: process.env.WORKSPACES_ACTIONS_URL!,
  tokens: { getToken: (ctx) => getDecryptedTokenFor(ctx.userId) },
  audit: { record: (e) => writeAudit(e) },
});
const tools = toOpenAITools(ws.listTools());
const { content } = await dispatchToolCall(ws, { name, arguments: args }, { userId });
```

Reads run immediately. Writes, sends, shares and deletes return `confirmation_required` until a person approves via `ws.confirm(id, ctx)`.
