import { getTool, TOOLS } from "./catalog/index.js";
import { WorkspacesClient, WorkspacesError, type ClientOptions } from "./client.js";
import { defaultPolicy, InMemoryPendingStore, newPendingId, type PendingActionStore, type Policy } from "./policy.js";
import { redactArgs, scrubError } from "./redact.js";
import { validateArgs } from "./schema.js";
import type {
  AuditEvent,
  AuditOutcome,
  AuditSink,
  CallContext,
  PendingAction,
  ServiceId,
  TokenProvider,
  ToolDefinition,
  ToolResult,
} from "./types.js";

export interface ControllerOptions extends ClientOptions {
  /** Supplies each user's Bearer token at call time (e.g. decrypt from the database). */
  tokens: TokenProvider;
  /** Who may do what. Default: reads run, everything else needs confirmation. */
  policy?: Policy & { isVisible?(tool: ToolDefinition): boolean };
  /** Where confirmations wait. Default: in-memory. */
  pending?: PendingActionStore;
  /** How long a confirmation stays valid. Default 10 minutes. */
  confirmationTtlMs?: number;
  /** Receives one event per call. Payloads are already redacted. */
  audit?: AuditSink;
  /**
   * Called when the audit sink throws. Default: console.error (no payload).
   * Before any non-read action, an "attempted" event is written first; if that
   * write fails the action is refused (fail closed), so nothing changes in
   * Google without an audit record.
   */
  onAuditError?: (err: unknown, event: AuditEvent) => void;
}

export interface ExecuteOptions {
  /**
   * Ask a human inline (e.g. MCP elicitation, a CLI prompt). When present, a
   * "confirm" decision calls this and waits; when absent, the action is queued
   * and a confirmation_required result goes back to the caller.
   */
  confirm?: (action: PendingAction) => Promise<boolean>;
}

/**
 * The controller every model talks to. It owns validation, policy,
 * confirmation, token lookup, the upstream call and the audit trail, so the
 * same guarantees hold whether the caller is Claude, GPT, Gemini, a local
 * model or the dashboard UI itself.
 */
export class WorkspacesController {
  private readonly client: WorkspacesClient;
  private readonly tokens: TokenProvider;
  private readonly policy: Policy & { isVisible?(tool: ToolDefinition): boolean };
  private readonly pending: PendingActionStore;
  private readonly ttl: number;
  private readonly audit?: AuditSink;
  private readonly onAuditError: (err: unknown, event: AuditEvent) => void;

  constructor(opts: ControllerOptions) {
    this.client = new WorkspacesClient(opts);
    this.tokens = opts.tokens;
    this.policy = opts.policy ?? defaultPolicy;
    this.pending = opts.pending ?? new InMemoryPendingStore();
    this.ttl = opts.confirmationTtlMs ?? 10 * 60_000;
    this.audit = opts.audit;
    this.onAuditError =
      opts.onAuditError ?? ((_err, ev) => console.error(`[workspaces-integrations] audit write failed for ${ev.tool} (${ev.outcome})`));
  }

  /** Tools the policy lets callers see, optionally narrowed to some services. */
  listTools(filter: { services?: ServiceId[] } = {}): ToolDefinition[] {
    return TOOLS.filter(
      (t) => (this.policy.isVisible ? this.policy.isVisible(t) : true) && (!filter.services || filter.services.includes(t.service)),
    );
  }

  /** Run a tool on behalf of ctx.userId. Never throws for expected failures. */
  async execute(name: string, rawArgs: unknown, ctx: CallContext, opts: ExecuteOptions = {}): Promise<ToolResult> {
    const started = Date.now();
    const tool = getTool(name);
    if (!tool) return { status: "error", tool: name, code: "unknown_tool", message: `Unknown tool "${name}".` };

    const args = (rawArgs ?? {}) as Record<string, unknown>;
    const problems = validateArgs(tool, args);
    if (problems.length) {
      await this.record(tool, args, ctx, "invalid_arguments", started, { error: problems.join("; ") });
      return { status: "error", tool: name, code: "invalid_arguments", message: `Invalid arguments: ${problems.join("; ")}` };
    }

    const decision = await this.policy.decide(tool, ctx);
    if (decision === "deny") {
      await this.record(tool, args, ctx, "denied", started);
      return { status: "denied", tool: name, message: `${tool.name} is not allowed for this user.` };
    }

    if (decision === "confirm") {
      const action = this.makePending(tool, args, ctx);
      if (opts.confirm) {
        const ok = await opts.confirm(action).catch(() => false);
        if (!ok) {
          await this.record(tool, args, ctx, "denied", started, { confirmationId: action.id, error: "declined by user" });
          return { status: "denied", tool: name, message: "The user declined this action. Do not retry unless they ask." };
        }
        return this.run(tool, args, ctx, started, action.id);
      }
      await this.pending.put(action);
      await this.record(tool, args, ctx, "pending_confirmation", started, { confirmationId: action.id });
      return {
        status: "confirmation_required",
        tool: name,
        confirmationId: action.id,
        summary: action.summary,
        risk: tool.risk,
        message: `Waiting for the user to approve: ${action.summary}. Tell the user what you want to do and ask them to approve it. Do not call this tool again for the same action.`,
      };
    }

    return this.run(tool, args, ctx, started);
  }

  /**
   * Run an action a human approved. Call this from your UI/API handler when the
   * user clicks Approve, never from a model tool. The stored arguments are used
   * as-is, so a model cannot change what was approved.
   */
  async confirm(confirmationId: string, ctx: CallContext): Promise<ToolResult> {
    const started = Date.now();
    const action = await this.pending.take(confirmationId, ctx.userId);
    if (!action) {
      return { status: "error", tool: "unknown", code: "invalid_arguments", message: "This approval has expired or was already used." };
    }
    const tool = getTool(action.tool)!;
    return this.run(tool, action.args, ctx, started, action.id);
  }

  /** Decline a queued action. */
  async reject(confirmationId: string, ctx: CallContext): Promise<boolean> {
    const action = await this.pending.take(confirmationId, ctx.userId);
    if (!action) return false;
    const tool = getTool(action.tool)!;
    await this.record(tool, action.args, ctx, "denied", Date.now(), { confirmationId, error: "declined by user" });
    return true;
  }

  /** Actions waiting for this user's approval (for a "pending approvals" UI). */
  async pendingFor(userId: string): Promise<PendingAction[]> {
    return this.pending.list(userId);
  }

  private makePending(tool: ToolDefinition, args: Record<string, unknown>, ctx: CallContext): PendingAction {
    const now = Date.now();
    return {
      id: newPendingId(),
      userId: ctx.userId,
      tool: tool.name,
      service: tool.service,
      risk: tool.risk,
      args: structuredClone(args),
      summary: tool.summarize ? tool.summarize(args) : tool.title,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + this.ttl).toISOString(),
    };
  }

  private async run(
    tool: ToolDefinition,
    args: Record<string, unknown>,
    ctx: CallContext,
    started: number,
    confirmationId?: string,
  ): Promise<ToolResult> {
    let token: string | null;
    try {
      token = await this.tokens.getToken(ctx);
    } catch {
      token = null;
    }
    if (!token) {
      await this.record(tool, args, ctx, "not_connected", started, { confirmationId, error: "no token" });
      return {
        status: "error",
        tool: tool.name,
        code: "unauthorized",
        message: "N&T Workspaces is not connected for this user. Add your Workspaces API token in Profile → Integrations.",
      };
    }

    if (tool.risk !== "read" && this.audit) {
      const ok = await this.record(tool, args, ctx, "attempted", started, { confirmationId });
      if (!ok) {
        return { status: "error", tool: tool.name, code: "upstream", message: "Audit log is unavailable, so this change was not made. Try again later." };
      }
    }

    try {
      const data = await this.client.call(tool, args, token, ctx.signal);
      await this.record(tool, args, ctx, "success", started, { confirmationId, httpStatus: 200 });
      return { status: "ok", tool: tool.name, data };
    } catch (err) {
      const e = err instanceof WorkspacesError ? err : new WorkspacesError("upstream", err instanceof Error ? err.message : "unknown error");
      const outcome: AuditOutcome = e.code === "not_connected" ? "not_connected" : e.code === "provider_error" ? "provider_error" : "error";
      await this.record(tool, args, ctx, outcome, started, { confirmationId, httpStatus: e.httpStatus, error: e.message });
      return { status: "error", tool: tool.name, code: e.code, message: e.message, httpStatus: e.httpStatus };
    }
  }

  private async record(
    tool: ToolDefinition,
    args: Record<string, unknown>,
    ctx: CallContext,
    outcome: AuditOutcome,
    started: number,
    extra: { confirmationId?: string; httpStatus?: number; error?: string } = {},
  ): Promise<boolean> {
    if (!this.audit) return true;
    const safeArgs = redactArgs(args);
    const event: AuditEvent = {
      at: new Date().toISOString(),
      userId: ctx.userId,
      actor: ctx.actor,
      correlationId: ctx.correlationId,
      tool: tool.name,
      service: tool.service,
      risk: tool.risk,
      outcome,
      args: safeArgs,
      // Summaries are built from redacted args so no address or body text reaches the log.
      summary: tool.summarize ? tool.summarize(safeArgs) : tool.title,
      durationMs: Date.now() - started,
      httpStatus: extra.httpStatus,
      error: extra.error ? scrubError(extra.error) : undefined,
      confirmationId: extra.confirmationId,
    };
    try {
      await this.audit.record(event);
      return true;
    } catch (err) {
      this.onAuditError(err, event);
      return false;
    }
  }
}
