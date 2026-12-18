# N&T Workspaces integrations (Google Workspace)

This folder documents the eight Google Workspace integrations that N&T Workspaces exposes, and the controller that lets any AI model use them safely from inside the IDEAS Dashboard.

| Service | Tools | What it's for | Reference |
|---|---|---|---|
| Google Drive | 10 | Search, read, create, share, move, copy, trash files | [gdrive.md](reference/gdrive.md) |
| Google Docs | 4 | Read a doc as text, create, append, find/replace | [gdocs.md](reference/gdocs.md) |
| Google Sheets | 6 | Read/write ranges, append rows, add tabs | [gsheets.md](reference/gsheets.md) |
| Google Slides | 4 | Read a deck, create, add slides, fill templates | [gslides.md](reference/gslides.md) |
| Gmail | 8 | Search, read, send, reply, draft, label | [gmail.md](reference/gmail.md) |
| Google Calendar | 8 | List/get/create/update/delete events, RSVP, free/busy | [gcalendar.md](reference/gcalendar.md) |
| Google Meet | 2 | Instant rooms, scheduled calls with Meet links | [gmeet.md](reference/gmeet.md) |
| Gemini Notes | 4 | Meeting transcripts and Gemini-generated notes | [gemini_notes.md](reference/gemini_notes.md) |

Every tool in one table: [reference/README.md](reference/README.md). Machine-readable: [openapi.json](openapi.json) (OpenAPI 3.1) and [tools.json](tools.json) (provider-neutral tool list with JSON Schemas).

The reference pages, `openapi.json` and `tools.json` are generated from the code catalog in `packages/workspaces-integrations/src/catalog/`, so the docs and the code cannot drift. To change an endpoint, edit the catalog and run `pnpm gen:docs` in that package.

---

## 1. The upstream API in one page

N&T Workspaces offers every integration two ways, with the same per-user token:

1. **Integration Actions API** (plain HTTPS + JSON). Base URL is configured as `WORKSPACES_ACTIONS_URL` (for example `https://<workspaces-host>/app-integrations/api/actions`). This is what our controller calls.
2. **N&T Workspaces MCP server** (`https://<workspaces-host>/mcp`, Streamable HTTP). Good for a person using Claude Code directly; see section 6 for why the dashboard does not point models at it.

**Auth.** `Authorization: Bearer <token>`. Each user generates their own token in N&T Workspaces: **API Token → API & CLI → Generate Token**. Each Google service must also be connected for that user under **My Apps** (Gemini Notes is a separate Google OAuth connection from Meet).

**Requests.** GET endpoints take query parameters. POST endpoints take a JSON body.

**Responses.**

| HTTP | Body | Meaning | Controller result |
|---|---|---|---|
| 200 | `{"success": true, ...}` | Worked. Fields beside `success` are the data. | `status: "ok"`, `data` = everything except `success` |
| 401/403 | — | Token missing, expired or not allowed | `code: "unauthorized"` |
| 404 | `{"success": false, "error": "..."}` | User has **not connected** that Google service | `code: "not_connected"` |
| 502 | `{"success": false, "error": "..."}` | **Google's own API rejected** the call (permissions, bad ID, quota) | `code: "provider_error"` |
| other 4xx/5xx | — | Upstream problem | `code: "upstream"` |

**Conventions worth knowing.**

- Docs, Sheets and Slides have **no list endpoint**: find IDs with `gdrive_search`, or take them from the URL (`docs.google.com/document/d/<ID>/edit`).
- New Docs/Sheets/Slides land in My Drive; move them with `gdrive_move`.
- Sheets writes are `USER_ENTERED` by default (`=SUM(A1:A2)` becomes a formula, `2026-01-31` becomes a date). Pass `raw: true` to store text literally. Call `gsheets_info` first.
- Calendar and Meet times are ISO 8601 **with a timezone offset**: `2026-09-10T14:00:00-04:00`.
- Slides `layout`: `TITLE_AND_BODY` (default), `TITLE`, `TITLE_ONLY`, `SECTION_HEADER`, `BLANK`.
- Gmail cannot permanently delete mail (scope is `gmail.modify + gmail.send`). `gmail_batch_modify` takes up to 1000 IDs.
- Gemini Notes caps: meetings 50, notes 50, transcript entries 1000.

---

## 2. Architecture

```
 ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌─────────────────────┐
 │ Claude       │  │ GPT / Azure  │  │ Gemini       │  │ Any MCP client      │
 │ (Anthropic)  │  │ (OpenAI fmt) │  │ (functions)  │  │ Claude Code, Cursor │
 └──────┬───────┘  └──────┬───────┘  └──────┬───────┘  └──────────┬──────────┘
        │ toAnthropicTools │ toOpenAITools   │ toGemini...          │ MCP (stdio / HTTP)
        └──────────────────┴────────┬────────┴──────────────────────┘
                                    ▼
                  ┌──────────────────────────────────────┐
                  │        WorkspacesController           │
                  │ validate → policy → confirm → token  │
                  │ → HTTP call → audit (redacted)       │
                  └───────────────┬──────────────────────┘
                                  │ Bearer <user's token>   (fetched per call, never stored)
                                  ▼
                 N&T Workspaces Integration Actions API → Google
```

One controller, many front doors. Every model, and the dashboard's own UI, goes through the same checks.

| Piece | File | Job |
|---|---|---|
| Catalog | `src/catalog/*.ts` | Every tool as data: name, description, JSON Schema, HTTP mapping, risk level, confirmation summary |
| Client | `src/client.ts` | HTTPS only, timeouts, GET-only retries, maps 401/404/502 to typed errors, base URL injected |
| Policy | `src/policy.ts` | Per-call allow / confirm / deny; service and tool allowlists; pending-action store |
| Controller | `src/controller.ts` | Runs a call end to end; `confirm(id)` / `reject(id)` for the approval UI |
| Redaction | `src/redact.ts` | Strips tokens, hashes email addresses, replaces bodies with lengths |
| Adapters | `src/adapters/index.ts` | OpenAI, Anthropic, Gemini and generic tool formats; `dispatchToolCall`; `toDashboardAudit` |
| MCP server | `src/server/mcp.ts`, `src/server/cli.ts` | Same tools over MCP, stdio or Streamable HTTP |

### Risk levels and confirmation

| Risk | Examples | Default policy |
|---|---|---|
| `read` | search, read, list, free/busy | runs immediately |
| `write` | create doc, append rows, add slide, label mail, draft | needs a human yes |
| `external` | send/reply email, share file, create/update event with attendees, RSVP, schedule Meet | needs a human yes |
| `destructive` | trash file, delete event | needs a human yes |

How confirmation works:

1. The model calls, say, `gmail_send`. The controller validates the arguments and returns
   `{ status: "confirmation_required", confirmationId, summary: "Send email \"Q4 numbers\" to alice@corp.com" }`. Nothing is sent.
2. The dashboard shows the summary to the person with Approve / Decline.
3. Approve calls `controller.confirm(confirmationId, ctx)` **from the dashboard's own API route**, not from a model tool. The controller runs the **stored** arguments, so the model cannot change what was approved. IDs are single-use, bound to the user, and expire after 10 minutes.

Hosts that can ask inline (an MCP client with elicitation, a CLI prompt) pass `confirm: async (action) => boolean` to `execute` instead.

---

## 3. Using it from the IDEAS Dashboard

Configuration (server-side env only; nothing in the repo):

```
WORKSPACES_ACTIONS_URL=https://<workspaces-host>/app-integrations/api/actions
```

Wire the dashboard's existing pieces in:

```ts
// src/lib/workspaces-controller.ts
import { WorkspacesController, toDashboardAudit } from "@ideas/workspaces-integrations";
import { workspacesToken } from "@/lib/workspaces";   // decrypts UserIntegration.tokenCipher
import { audit } from "@/lib/audit";

export const workspaces = new WorkspacesController({
  baseUrl: process.env.WORKSPACES_ACTIONS_URL!,
  tokens: { getToken: (ctx) => workspacesToken(ctx.userId) },
  audit: { record: (e) => audit(toDashboardAudit(e)) },
  // pending: a Prisma-backed PendingActionStore for multi-instance deployments
});
```

A chat route with any model (Anthropic shown; swap the adapter for OpenAI or Gemini):

```ts
import { toAnthropicTools, dispatchToolCall } from "@ideas/workspaces-integrations";

const tools = toAnthropicTools(workspaces.listTools());
// ...send `tools` with the messages; for each tool_use block:
const { content, isError } = await dispatchToolCall(
  workspaces,
  { name: block.name, arguments: block.input },
  { userId: session.user.id, actor: { kind: "ai", provider: "anthropic", model } },
);
// return { type: "tool_result", tool_use_id: block.id, content, is_error: isError }
```

| Provider | Tools | Call shape passed to `dispatchToolCall` |
|---|---|---|
| Anthropic | `toAnthropicTools` | `{ name: block.name, arguments: block.input }` |
| OpenAI / Azure OpenAI / OpenAI-compatible (vLLM, Ollama, LM Studio) | `toOpenAITools` | `{ name: call.function.name, arguments: call.function.arguments }` (string is fine) |
| Google Gemini | `toGeminiFunctionDeclarations` | `{ name: fc.name, arguments: fc.args }` |
| Vercel AI SDK, LangChain, custom | `toGenericTools` | `{ name, arguments }` |

The approval endpoint:

```ts
// POST /api/workspaces/approvals/:id   { decision: "approve" | "decline" }
const ctx = { userId: session.user.id, actor: { kind: "user" as const } };
return decision === "approve"
  ? workspaces.confirm(params.id, ctx)
  : workspaces.reject(params.id, ctx);
```

`workspaces.pendingFor(userId)` lists what is waiting, for a "Needs your approval" panel.

Narrow what a user or feature can do with a policy:

```ts
import { createPolicy } from "@ideas/workspaces-integrations";
createPolicy({ services: ["gdrive", "gdocs", "gsheets"], disabledTools: ["gdrive_share"], deny: ["destructive"] });
```

---

## 4. Using it from any MCP client

Build once (`pnpm install --ignore-workspace && pnpm build` in the package), then:

**One person, their own machine (stdio).** Claude Code:

```bash
claude mcp add ideas-workspaces --scope user \
  -e WORKSPACES_ACTIONS_URL=https://<workspaces-host>/app-integrations/api/actions \
  -e WORKSPACES_TOKEN=<your token> \
  -- node /path/to/packages/workspaces-integrations/dist/server/cli.js --transport stdio
```

Claude Desktop / Cursor / VS Code use the same command and env in their `mcpServers` JSON.

**Shared server (Streamable HTTP).** Each caller sends their own Workspaces token; the server keeps none.

```bash
WORKSPACES_ACTIONS_URL=... HOST=127.0.0.1 PORT=8787 node dist/server/cli.js --transport http
# client: url http://<host>:8787/mcp, header Authorization: Bearer <their token>
```

Put it behind the dashboard's TLS reverse proxy; it binds to 127.0.0.1 by default.

**Write modes** (`WORKSPACES_WRITE_MODE`):

| Mode | Behaviour |
|---|---|
| `confirm` (default) | Writes ask the person via MCP elicitation. Clients that cannot ask get a clear refusal. |
| `read-only` | Only read tools are listed. |
| `client-approves` | Stdio only. Trusts the MCP client's own per-call approval prompt (for example Claude Code's). |

Other env: `WORKSPACES_SERVICES=gdrive,gdocs` to limit services; `WORKSPACES_AUDIT_LOG=/path/file.jsonl` for a redacted JSON-lines audit trail (default: stderr).

Every tool also carries MCP annotations (`readOnlyHint`, `destructiveHint`, `openWorldHint`) so clients can style and gate them.

---

## 5. Security model

- **Tokens.** Fetched per call from the `TokenProvider` (in the dashboard: decrypted from `UserIntegration.tokenCipher`). Never stored, cached, logged or shown to a model. Outbound calls are HTTPS-only with redirects refused, so a token cannot be bounced to another host.
- **Base URL.** Always injected (`WORKSPACES_ACTIONS_URL`); not hardcoded.
- **Audit.** One event per call with user, model, tool, risk, outcome, duration and a summary built from **redacted** arguments: email addresses become `<email:1a2b3c4d>` (stable hash), bodies/content become `[123 chars]`, anything named like a token or secret becomes `[secret]`, and error messages are scrubbed of bearer tokens. For every non-read action an `attempted` event is written **before** the call; if the audit write fails, the action is refused (fail closed).
- **Human in the loop.** Anything that writes, sends, shares or deletes needs a person's approval by default; approvals are user-bound, single-use, expire in 10 minutes, and run the exact stored arguments.
- **Input validation.** Arguments are checked against the schema (types, required fields, enums, ISO timestamps, unknown fields refused) before any network call.
- **Least privilege.** Policies can hide services or tools per user or per feature; hidden tools are not even listed to the model.
- **Prompt injection.** Content read from Drive, Gmail or transcripts is data. Because writes need human approval of a plain-language summary, a malicious document cannot quietly make a model send mail or share files.

---

## 6. Why not point models straight at the upstream MCP server?

The upstream N&T Workspaces MCP server works well for one person in Claude Code. For the dashboard it lacks what the project requires: the dashboard's per-user encrypted tokens, its audit log, a human approval step before sending email or trashing files, per-feature tool limits, and support for non-MCP model APIs (plain OpenAI or Gemini function calling). The controller adds those and keeps the same tool names, so prompts and habits carry over.

---

## 7. Open questions (to confirm against the live API)

These were not stated in the in-app MCP Usage panels and are marked **ASSUMED** in the reference:

1. Exact response fields for each endpoint (only the `success` envelope is documented). Results are passed through unchanged.
2. `gdrive_share` `role` values: assumed Drive's `reader` / `commenter` / `writer`.
3. `gslides_read` `first_slide`: assumed to be a query parameter.
4. `gsheets_read` `render`: only `unformatted` is documented; `formatted` / `formula` assumed.
5. `gcalendar_update_event`: assumed to accept the same fields as create.
6. `gcalendar_rsvp` `response`: assumed `accepted` / `declined` / `tentative`.
7. Whether `gmail_send.to` accepts several comma-separated addresses.
8. Rate limits and token lifetime.

A five-minute check with a real token (one read per service plus `gmail_draft`) settles 1–7.
