import { randomUUID } from "node:crypto";
import type { CallContext, PendingAction, RiskLevel, ServiceId, ToolDefinition } from "./types.js";

export type PolicyDecision = "allow" | "confirm" | "deny";

/**
 * Decides, per call, whether a tool may run straight away, needs a human to
 * confirm it first, or is not allowed. Hosts can supply their own (per-user
 * roles, per-org allowlists); `defaultPolicy` is the safe baseline.
 */
export interface Policy {
  decide(tool: ToolDefinition, ctx: CallContext): PolicyDecision | Promise<PolicyDecision>;
}

export interface PolicyOptions {
  /** Only these services are visible/usable. Default: all. */
  services?: ServiceId[];
  /** Tools to hide entirely, by name. */
  disabledTools?: string[];
  /** Risk levels that run without confirmation. Default: ["read"]. */
  autoApprove?: RiskLevel[];
  /** Risk levels that are refused outright. Default: none. */
  deny?: RiskLevel[];
}

export function createPolicy(opts: PolicyOptions = {}): Policy & { isVisible(tool: ToolDefinition): boolean } {
  const auto = new Set<RiskLevel>(opts.autoApprove ?? ["read"]);
  const deny = new Set<RiskLevel>(opts.deny ?? []);
  const disabled = new Set(opts.disabledTools ?? []);
  const services = opts.services ? new Set(opts.services) : undefined;
  const isVisible = (tool: ToolDefinition) =>
    !disabled.has(tool.name) && (!services || services.has(tool.service)) && !deny.has(tool.risk);
  return {
    isVisible,
    decide(tool) {
      if (!isVisible(tool)) return "deny";
      return auto.has(tool.risk) ? "allow" : "confirm";
    },
  };
}

/** Reads run freely; anything that writes, sends, shares or deletes needs a human yes. */
export const defaultPolicy = createPolicy();

/**
 * Where actions that wait for confirmation are kept. The in-memory store is
 * fine for a single process; the dashboard should back this with its database
 * so a confirmation survives restarts and works across instances.
 */
export interface PendingActionStore {
  put(action: PendingAction): Promise<void> | void;
  /** Remove and return the action, only if it belongs to userId and has not expired. */
  take(id: string, userId: string): Promise<PendingAction | undefined> | PendingAction | undefined;
  list(userId: string): Promise<PendingAction[]> | PendingAction[];
}

export class InMemoryPendingStore implements PendingActionStore {
  private readonly items = new Map<string, PendingAction>();

  put(action: PendingAction): void {
    this.sweep();
    this.items.set(action.id, action);
  }

  take(id: string, userId: string): PendingAction | undefined {
    this.sweep();
    const a = this.items.get(id);
    if (!a || a.userId !== userId) return undefined;
    this.items.delete(id);
    return a;
  }

  list(userId: string): PendingAction[] {
    this.sweep();
    return [...this.items.values()].filter((a) => a.userId === userId);
  }

  private sweep(): void {
    const now = Date.now();
    for (const [id, a] of this.items) if (Date.parse(a.expiresAt) <= now) this.items.delete(id);
  }
}

export function newPendingId(): string {
  return `wsc_${randomUUID()}`;
}
