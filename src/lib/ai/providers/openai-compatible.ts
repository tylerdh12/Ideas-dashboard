import "server-only";
import { z } from "zod";
import { modelAllowed } from "../policy";
import { AiError, type LlmProvider } from "../types";

/**
 * Any OpenAI-compatible Chat Completions endpoint: a LiteLLM proxy (recommended: one place to
 * swap models from any vendor, with keys, budgets and logging), OpenAI, Azure OpenAI, vLLM, Ollama…
 * Uses JSON-schema structured output and validates the result locally with Zod either way.
 */
export function openAiCompatibleProvider(opts: { baseUrl: string; apiKey?: string; model: string; fastModel?: string; timeoutMs?: number; structuredOutput?: boolean; checkModel?: boolean }): LlmProvider {
  const url = `${opts.baseUrl.replace(/\/+$/, "")}/chat/completions`;
  return {
    name: "openai-compatible",
    async generateObject({ schema, schemaName, system, prompt, tier, maxTokens }) {
      const jsonSchema = z.toJSONSchema(schema, { target: "draft-7" });
      const send = async (structured: boolean) => {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 120_000);
        try {
          return await fetch(url, {
            method: "POST",
            signal: ctrl.signal,
            redirect: "error",
            headers: { "content-type": "application/json", ...(opts.apiKey ? { authorization: `Bearer ${opts.apiKey}` } : {}) },
            body: JSON.stringify({
              model: tier === "fast" ? (opts.fastModel ?? opts.model) : opts.model,
              max_tokens: maxTokens ?? 8000,
              messages: [
                {
                  role: "system",
                  content: structured
                    ? `${system}\nRespond only with JSON matching the "${schemaName}" schema.`
                    : `${system}\nRespond only with one JSON object, no prose and no code fences, matching this JSON Schema:\n${JSON.stringify(jsonSchema)}`,
                },
                { role: "user", content: prompt },
              ],
              ...(structured ? { response_format: { type: "json_schema", json_schema: { name: schemaName, strict: true, schema: jsonSchema } } } : {}),
            }),
          });
        } catch {
          throw new AiError("Could not reach the AI endpoint");
        } finally {
          clearTimeout(timer);
        }
      };
      // Gateways that don't support JSON-schema output (some Gemini-backed proxies) get the schema in the prompt instead.
      let res = await send(opts.structuredOutput !== false);
      if (res.status === 400 && opts.structuredOutput !== false) res = await send(false);
      if (res.status === 429) throw new AiError("AI is busy; try again in a minute", "rate_limit");
      if (res.status === 401 || res.status === 403) throw new AiError("AI credentials are missing or invalid", "auth");
      if (!res.ok) throw new AiError(`AI provider error (${res.status})`);
      const body = (await res.json()) as { model?: string; choices?: { message?: { content?: string | null; refusal?: string | null } }[] };
      // The gateway serves whatever model the key was provisioned for. If it says which, hold it to the policy.
      if (opts.checkModel && body.model && !modelAllowed(body.model)) throw new AiError(`Your key is for "${body.model}", which isn't approved for deal data. Provision a key for an approved Gemini model.`, "config");
      const msg = body.choices?.[0]?.message;
      if (msg?.refusal) throw new AiError("The model declined this request", "refusal");
      const text = msg?.content?.trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
      if (!text) throw new AiError("The model returned an empty response", "format");
      try {
        return schema.parse(JSON.parse(text));
      } catch {
        throw new AiError("The model returned an unexpected format", "format");
      }
    },
  };
}
