/**
 * Adapters that turn the tool catalog into each model provider's tool format,
 * and a single dispatcher that runs a model's tool call through the controller.
 *
 * The model never sees tokens or the base URL; it only sees names, descriptions
 * and JSON Schemas, and gets back JSON results.
 */
import type { WorkspacesController, ExecuteOptions } from "../controller.js";
import { inputSchema } from "../schema.js";
import type { AuditEvent, CallContext, JsonSchema, ToolDefinition, ToolResult } from "../types.js";

/** Text appended to every description so any model knows the confirmation contract. */
function modelDescription(tool: ToolDefinition): string {
  const parts = [tool.description];
  if (tool.risk !== "read") {
    parts.push(
      `[${tool.risk}] May return status "confirmation_required": then tell the user what you intend and wait for them to approve in the app. Do not repeat the call.`,
    );
  }
  return parts.join(" ");
}

/** OpenAI Chat Completions / Responses `tools` entries (also works for most OpenAI-compatible servers: Azure, vLLM, Ollama, LM Studio). */
export function toOpenAITools(tools: ToolDefinition[]) {
  return tools.map((t) => ({
    type: "function" as const,
    function: { name: t.name, description: modelDescription(t), parameters: inputSchema(t) },
  }));
}

/** Anthropic Messages API `tools` entries. */
export function toAnthropicTools(tools: ToolDefinition[]) {
  return tools.map((t) => ({ name: t.name, description: modelDescription(t), input_schema: inputSchema(t) }));
}

/** Google Gemini `functionDeclarations` (OpenAPI-subset schema: no additionalProperties/default, typed items). */
export function toGeminiFunctionDeclarations(tools: ToolDefinition[]) {
  return tools.map((t) => ({ name: t.name, description: modelDescription(t), parameters: geminiSchema(inputSchema(t)) }));
}

function geminiSchema(s: JsonSchema): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  out.type = (s.type ?? "string").toUpperCase();
  if (s.description) out.description = s.description;
  if (s.enum) out.enum = s.enum.map(String);
  if (s.format === "date-time") out.format = "date-time";
  if (s.minimum !== undefined) out.minimum = s.minimum;
  if (s.maximum !== undefined) out.maximum = s.maximum;
  if (s.type === "array") out.items = geminiSchema(s.items?.type ? s.items : { type: "string" });
  if (s.properties) {
    out.properties = Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, geminiSchema(v)]));
    if (s.required?.length) out.required = [...s.required];
  }
  return out;
}

/** Provider-neutral form: name, description, JSON Schema, risk. Use for LangChain, Vercel AI SDK, custom agents. */
export function toGenericTools(tools: ToolDefinition[]) {
  return tools.map((t) => ({
    name: t.name,
    service: t.service,
    title: t.title,
    risk: t.risk,
    description: modelDescription(t),
    inputSchema: inputSchema(t),
  }));
}

/**
 * Run one model tool call. Accepts arguments as an object or a JSON string
 * (OpenAI sends strings) and returns a JSON string suitable for a tool_result.
 */
export async function dispatchToolCall(
  controller: WorkspacesController,
  call: { name: string; arguments: unknown },
  ctx: CallContext,
  opts?: ExecuteOptions,
): Promise<{ result: ToolResult; content: string; isError: boolean }> {
  let args: unknown = call.arguments;
  if (typeof args === "string") {
    try {
      args = args.trim() ? JSON.parse(args) : {};
    } catch {
      const result: ToolResult = { status: "error", tool: call.name, code: "invalid_arguments", message: "Arguments were not valid JSON." };
      return { result, content: JSON.stringify(result), isError: true };
    }
  }
  const result = await controller.execute(call.name, args, ctx, opts);
  return { result, content: JSON.stringify(result), isError: result.status === "error" || result.status === "denied" };
}

/**
 * Map an audit event onto the IDEAS Dashboard's audit() shape
 * ({ actorId, action, entityType, entityId, summary }). Contains no token,
 * email address or content.
 */
export function toDashboardAudit(e: AuditEvent) {
  return {
    actorId: e.userId,
    action: `workspaces.${e.tool}.${e.outcome}`,
    entityType: "workspaces_integration",
    entityId: e.service,
    summary: [
      e.summary,
      e.actor?.kind === "ai" ? `via ${e.actor.provider ?? "ai"}${e.actor.model ? `/${e.actor.model}` : ""}` : undefined,
      e.error ? `error: ${e.error}` : undefined,
    ]
      .filter(Boolean)
      .join(" · "),
  };
}
