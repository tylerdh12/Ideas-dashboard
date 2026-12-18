import "server-only";
import { db } from "../db";
import { env } from "../env";
import { anthropicProvider } from "./providers/anthropic";
import { openAiCompatibleProvider } from "./providers/openai-compatible";
import { assertAllowed } from "./policy";
import { assertSafeBaseUrl } from "./safe-url";
import { AiError, type LlmProvider } from "./types";

export { AiError } from "./types";
export type { LlmProvider } from "./types";

/**
 * Which model a request uses:
 *  1. the signed-in user's own settings (Profile → AI), with their own API key, if they set them;
 *  2. otherwise the org default from env, only if AI_ORG_DEFAULT_FOR_ALL=true;
 *  3. otherwise AI is unavailable for that user and the UI tells them to add a key.
 *
 * Org default providers (env AI_PROVIDER):
 *   openai-compatible -> AI_BASE_URL (+ AI_API_KEY): LiteLLM, OpenAI, Azure OpenAI, vLLM, Ollama…
 *   anthropic         -> Claude with ANTHROPIC_API_KEY
 *   bedrock           -> Claude on Amazon Bedrock in AWS_REGION (IAM credentials; e.g. GovCloud)
 */
export const orgDefaultAvailable = env.AI_PROVIDER !== "off" && env.AI_ORG_DEFAULT_FOR_ALL === "true";
/** AI UI is shown when users can bring their own key or an org default exists. */
export const aiEnabled = env.AI_FEATURES !== "false";

function orgProvider(): LlmProvider {
  switch (env.AI_PROVIDER) {
    case "openai-compatible":
      if (!env.AI_BASE_URL || !env.AI_MODEL) throw new AiError("Set AI_BASE_URL and AI_MODEL for the org default", "config");
      assertAllowed("openai-compatible", env.AI_MODEL);
      return openAiCompatibleProvider({ baseUrl: env.AI_BASE_URL, apiKey: env.AI_API_KEY, model: env.AI_MODEL, fastModel: env.AI_MODEL_FAST });
    case "anthropic":
    case "bedrock":
      assertAllowed(env.AI_PROVIDER, env.AI_MODEL ?? "claude");
      return anthropicProvider({ bedrock: env.AI_PROVIDER === "bedrock", model: env.AI_MODEL, fastModel: env.AI_MODEL_FAST, region: env.AWS_REGION });
    default:
      throw new AiError("No org default AI provider is configured", "config");
  }
}

export function providerFromSettings(s: { provider: "WORKSPACES_LLM" | "OPENAI_COMPATIBLE" | "ANTHROPIC"; baseUrl: string | null; model: string; fastModel: string | null; apiKey: string | null }): LlmProvider {
  const kind = s.provider === "WORKSPACES_LLM" ? "workspaces" : s.provider === "ANTHROPIC" ? "anthropic" : "openai-compatible";
  assertAllowed(kind, s.model);
  if (s.fastModel) assertAllowed(kind, s.fastModel);
  if (s.provider === "WORKSPACES_LLM") {
    // N&T Workspaces gateway: OpenAI-compatible, and the key is locked to the model it was provisioned
    // for (the model field is ignored by the gateway). The URL comes only from server config.
    if (!env.WORKSPACES_LLM_URL) throw new AiError("The Workspaces AI gateway isn't set up on this server (WORKSPACES_LLM_URL)", "config");
    if (!s.apiKey) throw new AiError("Add your Workspaces LLM key in Profile → AI", "config");
    return openAiCompatibleProvider({ baseUrl: env.WORKSPACES_LLM_URL, apiKey: s.apiKey, model: s.model, checkModel: true });
  }
  if (s.provider === "ANTHROPIC") {
    if (!s.apiKey) throw new AiError("Add your Anthropic API key in Profile → AI", "config");
    return anthropicProvider({ bedrock: false, apiKey: s.apiKey, model: s.model, fastModel: s.fastModel ?? undefined });
  }
  if (!s.baseUrl) throw new AiError("Add your endpoint URL in Profile → AI", "config");
  return openAiCompatibleProvider({ baseUrl: s.baseUrl, apiKey: s.apiKey ?? undefined, model: s.model, fastModel: s.fastModel ?? undefined });
}

export async function getProviderFor(userId: string): Promise<LlmProvider> {
  const s = await db.aiSettings.findUnique({ where: { userId } });
  if (s) {
    const baseUrl = s.provider === "OPENAI_COMPATIBLE" && s.baseUrl ? await assertSafeBaseUrl(s.baseUrl) : null; // re-checked every call (DNS can change)
    return providerFromSettings({ ...s, baseUrl, apiKey: s.apiKeyCipher ?? null /* decrypted transparently by the db layer */ });
  }
  if (orgDefaultAvailable) return orgProvider();
  throw new AiError("Set up your AI model and key in Profile → AI to use this", "config");
}
