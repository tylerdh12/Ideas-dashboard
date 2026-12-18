# AI

## Default: N&T Workspaces LLM gateway, Gemini only

- Text: OpenAI-compatible `POST {WORKSPACES_LLM_URL}/chat/completions`, `Authorization: Bearer <the person's text key>`.
- Embeddings: `POST {WORKSPACES_LLM_URL}/embed` with `{instances:[{content}]}`, answer `predictions[i].embeddings.values`.
- Every person provisions their **own** keys in Workspaces → LLM Keys and pastes them in Profile → AI. Keys are stored encrypted; only the last 4 characters are ever shown. Nobody's key is used for anyone else.
- The gateway locks each key to the model it was provisioned for, so the profile asks which model that was.

### Model policy (federal data)

Only Gemini models may be used with deal data. Enforced in `src/lib/ai/policy.ts` on save, on every call, and on the model name the gateway reports back:

| Setting | Default |
| --- | --- |
| `AI_ALLOWED_PROVIDERS` | `workspaces` in staging/production |
| `AI_ALLOWED_MODELS` | `^gemini-` (Claude, Gemma and others are refused) |
| `AI_ALLOWED_EMBED_MODELS` | `^text-embedding-00[45]$` |

Recommended: a `_standard-us` Gemini variant (for example `gemini-3.5-flash_standard-us`) for text, and `text-embedding-005` for embeddings.

### Setting up keys (what to tell users)

1. Workspaces → **LLM Keys** → Text Generation Key: gateway **N&T Workspaces (internal)**, pick an approved Gemini model, **Provision Key**, copy it (shown once).
2. Text Embedding Key: pick **text-embedding-005**, **Provision Key**, copy it.
3. Dashboard → Profile → AI: choose the same model, paste both keys, Save, then **Test connection**.

## CUI never goes to a model

A deal or document marked CUI is never sent to any model, embedded, or copied to Drive for Gemini.
See SECURITY.md, "Controlled Unclassified Information".

Before any AI task runs on a deal, the person sees a CUI warning and must tick "This deal has no
CUI". The server refuses the request without that confirmation (`runAi(..., confirmedNoCui)`), and
the audit entry records it. The command menu's "Ask the pipeline" box warns not to type CUI.

## What is sent to a model

Only the deal fields needed for the task (title, agency, office, description, value, dates, set-aside, vehicle, incumbent, competitors, strategy, recent notes). Contact emails are never sent. Model output is validated against a schema and shown as a suggestion; scores are never saved without a person entering them.

## Search by meaning

Deal details, notes and document text are split into ~2,000-character passages and embedded in the background with the editor's own embeddings key. Only vectors are stored (encrypted), with the model name, so the index can be rebuilt if the model changes. At 768 dimensions that's about 3 KB per passage; 1,000 deals with documents is roughly 50–150 MB.

## Other providers

For development or if policy changes, OpenAI-compatible endpoints (LiteLLM, Azure OpenAI, vLLM…) and Anthropic can be enabled with `AI_ALLOWED_PROVIDERS` and `AI_ALLOWED_MODELS`. Custom endpoints must be https and may not resolve to private addresses unless listed in `AI_ALLOWED_BASE_URLS`.
