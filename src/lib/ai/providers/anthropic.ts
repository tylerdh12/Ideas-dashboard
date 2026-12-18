import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { AnthropicBedrockMantle } from "@anthropic-ai/bedrock-sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { AiError, type LlmProvider } from "../types";

/** Claude via the Anthropic API ("anthropic") or Amazon Bedrock ("bedrock", e.g. a GovCloud region). */
export function anthropicProvider(opts: { bedrock: boolean; apiKey?: string; model?: string; fastModel?: string; region?: string }): LlmProvider {
  const client = opts.bedrock
    ? new AnthropicBedrockMantle({ awsRegion: opts.region })
    : new Anthropic(opts.apiKey ? { apiKey: opts.apiKey } : {});
  const smart = opts.model ?? (opts.bedrock ? "anthropic.claude-opus-5-5" : "claude-opus-5-5");
  const fast = opts.fastModel ?? smart;

  return {
    name: opts.bedrock ? "bedrock" : "anthropic",
    async generateObject({ schema, system, prompt, tier, maxTokens }) {
      const params = {
        model: tier === "fast" ? fast : smart,
        max_tokens: maxTokens ?? 16000,
        system,
        output_config: { effort: tier === "fast" ? ("low" as const) : ("high" as const), format: zodOutputFormat(schema) },
        messages: [{ role: "user" as const, content: prompt }],
      };
      try {
        // First-party API: server-side fallback keeps the request alive if the primary model declines.
        const res = opts.bedrock
          ? await client.messages.parse(params)
          : await (client as Anthropic).beta.messages.parse({ ...params, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" });
        if (res.stop_reason === "refusal") throw new AiError("The model declined this request", "refusal");
        if (!res.parsed_output) throw new AiError("The model returned an unexpected format", "format");
        return schema.parse(res.parsed_output);
      } catch (e) {
        if (e instanceof AiError) throw e;
        if (e instanceof Anthropic.RateLimitError) throw new AiError("AI is busy; try again in a minute", "rate_limit");
        if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new AiError("AI credentials are missing or invalid", "auth");
        if (e instanceof Anthropic.APIError) throw new AiError(`AI provider error (${e.status})`);
        throw new AiError("Could not reach the AI provider");
      }
    },
  };
}
