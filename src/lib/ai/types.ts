import type { z } from "zod";

/**
 * The one interface every AI feature uses. Adding a provider = one file implementing this.
 * Features never import a vendor SDK directly.
 */
export interface LlmProvider {
  readonly name: string;
  generateObject<T extends z.ZodType>(req: {
    schema: T;
    schemaName: string;
    system: string;
    prompt: string;
    /** "fast" routes to AI_MODEL_FAST when set (cheap, simple tasks); "smart" to AI_MODEL */
    tier: "fast" | "smart";
    maxTokens?: number;
  }): Promise<z.infer<T>>;
}

export class AiError extends Error {
  constructor(message: string, readonly kind: "config" | "rate_limit" | "auth" | "refusal" | "format" | "upstream" = "upstream") {
    super(message);
  }
}
