/**
 * Core types for the N&T Workspaces integration controller.
 *
 * Everything here is provider-agnostic: a tool is plain data (name, JSON Schema,
 * HTTP mapping, risk level), so any model or framework can consume it.
 */

/** The eight Google Workspace services exposed by N&T Workspaces App Integrations. */
export type ServiceId =
  | "gdrive"
  | "gdocs"
  | "gsheets"
  | "gslides"
  | "gmail"
  | "gcalendar"
  | "gmeet"
  | "gemini_notes";

/**
 * How dangerous a tool is.
 * - read: no side effects.
 * - write: creates or changes content the user owns (create doc, append rows, add slide).
 * - external: sends something to other people or changes who can see data (send email, share file, invite attendees).
 * - destructive: removes or cancels something (trash file, delete event).
 */
export type RiskLevel = "read" | "write" | "external" | "destructive";

export type HttpMethod = "GET" | "POST";

/** Minimal JSON Schema subset used for tool parameters. */
export interface JsonSchema {
  type?: "string" | "integer" | "number" | "boolean" | "array" | "object";
  description?: string;
  enum?: readonly (string | number | boolean)[];
  default?: unknown;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
  format?: string;
  items?: JsonSchema;
  properties?: Record<string, JsonSchema>;
  required?: readonly string[];
  additionalProperties?: boolean | JsonSchema;
}

/** Where a parameter goes in the upstream HTTP request. */
export type ParamLocation = "path" | "query" | "body";

export interface ToolParam {
  schema: JsonSchema;
  required?: boolean;
  /** Defaults: path if the name appears as {name} in the path, query for GET, body for POST. */
  in?: ParamLocation;
  /** Upstream field name, if different from the tool argument name. */
  upstreamName?: string;
}

export interface ToolDefinition {
  /** Stable tool name, identical to the upstream MCP tool name (e.g. gdrive_search). */
  name: string;
  service: ServiceId;
  /** Short human title. */
  title: string;
  /** Model-facing description: what it does and when to use it. */
  description: string;
  method: HttpMethod;
  /** Path relative to the actions base URL, with {param} placeholders. */
  path: string;
  params: Record<string, ToolParam>;
  risk: RiskLevel;
  /** OAuth scope the upstream provider connection uses. */
  scope?: string;
  /** Extra caveats; anything marked ASSUMED was not stated in the source docs. */
  notes?: string[];
  /** Builds a one-line, human-readable summary for confirmation prompts and audit logs. */
  summarize?: (args: Record<string, unknown>) => string;
}

export interface ServiceDefinition {
  id: ServiceId;
  name: string;
  description: string;
  scope: string;
  notes: string[];
  tools: ToolDefinition[];
}

/** Successful upstream response envelope. */
export interface ActionSuccess<T = Record<string, unknown>> {
  success: true;
  data: T;
}

/** Context for one tool call. The host app builds this per request. */
export interface CallContext {
  /** Who is acting. Used for audit, policy and token lookup. Never sent upstream. */
  userId: string;
  /** Optional: which AI model/provider requested the call (for audit). */
  actor?: { kind: "user" | "ai"; model?: string; provider?: string };
  /** Optional correlation id (request id, chat id). */
  correlationId?: string;
  /** Abort long calls. */
  signal?: AbortSignal;
}

/** Supplies the per-user Bearer token at call time. The token is never stored by this package. */
export interface TokenProvider {
  getToken(ctx: CallContext): Promise<string | null>;
}

export type AuditOutcome =
  | "attempted"
  | "success"
  | "denied"
  | "pending_confirmation"
  | "not_connected"
  | "provider_error"
  | "invalid_arguments"
  | "error";

export interface AuditEvent {
  at: string;
  userId: string;
  actor?: CallContext["actor"];
  correlationId?: string;
  tool: string;
  service: ServiceId;
  risk: RiskLevel;
  outcome: AuditOutcome;
  /** Arguments with long/sensitive values redacted. */
  args: Record<string, unknown>;
  summary: string;
  durationMs: number;
  httpStatus?: number;
  error?: string;
  confirmationId?: string;
}

export interface AuditSink {
  record(event: AuditEvent): Promise<void> | void;
}

export interface PendingAction {
  id: string;
  userId: string;
  tool: string;
  service: ServiceId;
  risk: RiskLevel;
  args: Record<string, unknown>;
  summary: string;
  createdAt: string;
  expiresAt: string;
}

/** Result of a controller call. Never throws for expected failures; models get a clear message. */
export type ToolResult =
  | { status: "ok"; tool: string; data: unknown }
  | {
      status: "confirmation_required";
      tool: string;
      confirmationId: string;
      summary: string;
      risk: RiskLevel;
      message: string;
    }
  | { status: "denied"; tool: string; message: string }
  | {
      status: "error";
      tool: string;
      code: "not_connected" | "provider_error" | "invalid_arguments" | "unauthorized" | "unknown_tool" | "network" | "upstream";
      message: string;
      httpStatus?: number;
    };
