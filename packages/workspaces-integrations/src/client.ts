import { paramLocation } from "./schema.js";
import type { ToolDefinition } from "./types.js";

export type WorkspacesErrorCode = "not_connected" | "provider_error" | "unauthorized" | "network" | "upstream";

/** Raised by the HTTP client. The controller turns these into model-friendly results. */
export class WorkspacesError extends Error {
  constructor(
    public readonly code: WorkspacesErrorCode,
    message: string,
    public readonly httpStatus?: number,
  ) {
    super(message);
    this.name = "WorkspacesError";
  }
}

export interface ClientOptions {
  /**
   * Actions base URL, e.g. the value of WORKSPACES_ACTIONS_URL.
   * Required: this package never hardcodes the host.
   */
  baseUrl: string;
  /** Per-request timeout. Default 30 s. */
  timeoutMs?: number;
  /** Retries for idempotent GETs on network errors, 429 and 5xx (not 502 provider rejections). Default 2. */
  getRetries?: number;
  /** Injected fetch (tests, proxies). Defaults to global fetch. */
  fetch?: typeof fetch;
  /** Sent as User-Agent. */
  userAgent?: string;
}

export interface BuiltRequest {
  method: "GET" | "POST";
  url: string;
  body?: string;
}

/** Map tool arguments onto the upstream path, query string and JSON body. */
export function buildRequest(baseUrl: string, tool: ToolDefinition, args: Record<string, unknown>): BuiltRequest {
  let path = tool.path;
  const query = new URLSearchParams();
  const body: Record<string, unknown> = {};

  for (const [name, param] of Object.entries(tool.params)) {
    const value = args[name] ?? param.schema.default;
    if (value === undefined || value === null) continue;
    const upstream = param.upstreamName ?? name;
    switch (paramLocation(tool, name, param)) {
      case "path":
        path = path.replace(`{${name}}`, encodeURIComponent(String(value)));
        break;
      case "query":
        query.set(upstream, Array.isArray(value) ? value.join(",") : String(value));
        break;
      case "body":
        body[upstream] = value;
        break;
    }
  }
  if (/\{[^}]+\}/.test(path)) throw new WorkspacesError("upstream", `missing path parameter in ${tool.path}`);

  const base = baseUrl.replace(/\/+$/, "");
  const qs = query.toString();
  const url = `${base}${path}${qs ? `?${qs}` : ""}`;
  return tool.method === "GET" ? { method: "GET", url } : { method: "POST", url, body: JSON.stringify(body) };
}

/** Thin HTTP client for the N&T Workspaces Integration Actions API. Stateless; token passed per call. */
export class WorkspacesClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly getRetries: number;
  private readonly fetchImpl: typeof fetch;
  private readonly userAgent: string;

  constructor(opts: ClientOptions) {
    if (!opts.baseUrl) throw new Error("WorkspacesClient: baseUrl is required (set WORKSPACES_ACTIONS_URL)");
    const u = new URL(opts.baseUrl);
    if (u.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(u.hostname)) {
      throw new Error("WorkspacesClient: baseUrl must use https");
    }
    this.baseUrl = opts.baseUrl;
    this.timeoutMs = opts.timeoutMs ?? 30_000;
    this.getRetries = opts.getRetries ?? 2;
    this.fetchImpl = opts.fetch ?? globalThis.fetch.bind(globalThis);
    this.userAgent = opts.userAgent ?? "ideas-workspaces-integrations/0.1";
  }

  /** Call one tool. Returns the upstream payload without the `success` flag. */
  async call(tool: ToolDefinition, args: Record<string, unknown>, token: string, signal?: AbortSignal): Promise<unknown> {
    const req = buildRequest(this.baseUrl, tool, args);
    const attempts = req.method === "GET" ? this.getRetries + 1 : 1;
    let lastError: unknown;
    for (let attempt = 0; attempt < attempts; attempt++) {
      if (attempt > 0) await sleep(250 * 2 ** (attempt - 1));
      try {
        return await this.once(req, token, signal);
      } catch (err) {
        lastError = err;
        if (!(err instanceof WorkspacesError) || !isRetryable(err)) throw err;
      }
    }
    throw lastError;
  }

  private async once(req: BuiltRequest, token: string, signal?: AbortSignal): Promise<unknown> {
    const timeout = AbortSignal.timeout(this.timeoutMs);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    let res: Response;
    try {
      res = await this.fetchImpl(req.url, {
        method: req.method,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
          "User-Agent": this.userAgent,
          ...(req.body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: req.body,
        signal: combined,
        redirect: "error",
      });
    } catch (err) {
      const msg = err instanceof Error && err.name === "TimeoutError" ? "request timed out" : "network error";
      throw new WorkspacesError("network", msg);
    }

    let payload: unknown = null;
    const text = await res.text();
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = { raw: text.slice(0, 2000) };
      }
    }
    const upstreamError =
      payload && typeof payload === "object" && "error" in payload ? String((payload as { error: unknown }).error) : undefined;

    if (res.status === 404) {
      throw new WorkspacesError(
        "not_connected",
        upstreamError ?? "This Google service is not connected for this user. Connect it in N&T Workspaces → My Apps.",
        404,
      );
    }
    if (res.status === 502) {
      throw new WorkspacesError("provider_error", upstreamError ?? "Google rejected the request.", 502);
    }
    if (res.status === 401 || res.status === 403) {
      throw new WorkspacesError("unauthorized", "The Workspaces API token is missing, expired or not allowed. Generate a new one in API Token → API & CLI.", res.status);
    }
    if (!res.ok) {
      throw new WorkspacesError("upstream", upstreamError ?? `Workspaces API returned HTTP ${res.status}`, res.status);
    }
    if (payload && typeof payload === "object" && (payload as { success?: unknown }).success === false) {
      throw new WorkspacesError("provider_error", upstreamError ?? "The action failed.", res.status);
    }
    if (payload && typeof payload === "object" && "success" in payload) {
      const { success: _ok, ...rest } = payload as Record<string, unknown>;
      return rest;
    }
    return payload;
  }
}

function isRetryable(err: WorkspacesError): boolean {
  if (err.code === "network") return true;
  return err.code === "upstream" && err.httpStatus !== undefined && (err.httpStatus === 429 || err.httpStatus >= 500);
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
