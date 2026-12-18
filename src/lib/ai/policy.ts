import "server-only";
import { env } from "../env";
import { AiError } from "./types";

/**
 * Model policy for federal data. Deal data may only go to models the organization has approved:
 * by default, Gemini models through the N&T Workspaces gateway. Set by the server admin in env:
 *   AI_ALLOWED_PROVIDERS  comma list of workspaces | openai-compatible | anthropic | bedrock
 *                         (default: workspaces in staging/production, all in development)
 *   AI_ALLOWED_MODELS     regex for text models (default ^gemini-)
 *   AI_ALLOWED_EMBED_MODELS regex for embedding models (default ^text-embedding-00[45]$)
 * The *_standard-us variants are preferred for federal data where offered (US data processing).
 */
export type ProviderKind = "workspaces" | "openai-compatible" | "anthropic" | "bedrock";

const prodLike = env.APP_ENV === "production" || env.APP_ENV === "staging";

export const WORKSPACES_TEXT_MODELS = [
  "gemini-3.5-flash_standard-us",
  "gemini-3.1-flash-lite_standard-us",
  "gemini-3.8-flash",
  "gemini-3.7-flash",
  "gemini-3.6-flash",
  "gemini-3.5-flash",
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-3-flash-preview",
  "gemini-2.5-flash",
];
export const WORKSPACES_EMBED_MODELS = ["text-embedding-005", "text-embedding-004"];

export function allowedProviders(): ProviderKind[] {
  const raw = env.AI_ALLOWED_PROVIDERS ?? (prodLike ? "workspaces" : "workspaces,openai-compatible,anthropic,bedrock");
  return raw.split(",").map((s) => s.trim()).filter(Boolean) as ProviderKind[];
}

const textRe = () => new RegExp(env.AI_ALLOWED_MODELS ?? "^gemini-", "i");
const embedRe = () => new RegExp(env.AI_ALLOWED_EMBED_MODELS ?? "^text-embedding-00[45]$", "i");

export const modelAllowed = (model: string) => textRe().test(model);
export const embedModelAllowed = (model: string) => embedRe().test(model);

export function assertAllowed(provider: ProviderKind, model: string) {
  if (!allowedProviders().includes(provider)) throw new AiError(`This server's AI policy doesn't allow the ${provider} provider for deal data`, "config");
  if (!modelAllowed(model)) throw new AiError(`The model "${model}" isn't approved for deal data here. Use an approved Gemini model.`, "config");
}

export function policySummary() {
  return { providers: allowedProviders(), textModels: env.AI_ALLOWED_MODELS ?? "^gemini-", embedModels: env.AI_ALLOWED_EMBED_MODELS ?? "^text-embedding-00[45]$" };
}
