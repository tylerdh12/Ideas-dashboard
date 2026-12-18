import "server-only";
import { z } from "zod";
import { BUILD_PLACEHOLDER_URL, ensureDatabaseUrl } from "./db-url";

// On N&T Workspaces the database arrives as an injected CATALYST_CRED_* credential, not DATABASE_URL.
ensureDatabaseUrl();

const building = process.env.NEXT_PHASE === "phase-production-build";

/** Validated at first import; the app refuses to start with an unsafe production config. */
const schema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    APP_ENV: z.enum(["development", "test", "staging", "production"]).default("development"),
    DATABASE_URL: z.string().url(),
    AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 characters (openssl rand -base64 32)").optional(),
    AUTH_DEV_LOGIN: z.enum(["true", "false"]).default("false"),
    AUTH_ALLOWED_DOMAINS: z.string().optional(),
    /** Sign in with an N&T Workspaces token; its Google identity is the login. */
    AUTH_WORKSPACES: z.enum(["true", "false"]).default("false"),
    /** How often a Workspaces sign-in is re-checked against Google (minutes). */
    AUTH_REVERIFY_MINUTES: z.coerce.number().int().min(1).max(60).default(15),
    /** "false" hides every AI feature for everyone */
    AI_FEATURES: z.enum(["true", "false"]).default("true"),
    AI_PROVIDER: z.enum(["off", "openai-compatible", "anthropic", "bedrock"]).default("off"),
    AI_MODEL: z.string().optional(),
    AI_MODEL_FAST: z.string().optional(),
    AI_BASE_URL: z.string().url().optional(),
    AI_API_KEY: z.string().optional(),
    /** "true": users without their own AI settings fall back to the org default above */
    AI_ORG_DEFAULT_FOR_ALL: z.enum(["true", "false"]).default("false"),
    /** Comma-separated base URLs users may use even though they are internal (e.g. a LiteLLM proxy) */
    AI_ALLOWED_BASE_URLS: z.string().optional(),
    /** Model policy (see lib/ai/policy.ts). Federal data: Gemini through the Workspaces gateway only. */
    AI_ALLOWED_PROVIDERS: z.string().optional(),
    AI_ALLOWED_MODELS: z.string().optional(),
    AI_ALLOWED_EMBED_MODELS: z.string().optional(),
    /** Field encryption key provider: "aws-kms" in production, "local" for development */
    ENCRYPTION_PROVIDER: z.enum(["local", "aws-kms"]).default("local"),
    KMS_KEY_ID: z.string().optional(),
    /** Local master key (dev only): 32 random bytes, base64 */
    APP_ENCRYPTION_KEY: z.string().min(32).optional(),
    FIELD_ENCRYPTION: z.enum(["on", "off"]).default("on"),
    DB_SCHEMA: z.string().regex(/^[a-z_][a-z0-9_]{0,62}$/).default("public"),
    AWS_REGION: z.string().optional(),
    SHEETS_CSV_URL: z.string().url().optional(),
    SYNC_TOKEN: z.string().min(32).optional(),
    /** Bearer token for /api/cron/* (job worker, digest, sheet reconcile) */
    CRON_TOKEN: z.string().min(32).optional(),
    /** Public URL of the app, used in links written to Drive/Sheets/digests */
    APP_URL: z.string().url().optional(),

    // ---- Google Workspace, only through the N&T Workspaces Integration Actions API ----
    /** Drive folder that holds one folder per deal (per environment, e.g. "IDEAS - dev") */
    GDRIVE_PARENT_FOLDER_ID: z.string().optional(),
    /**
     * How documents get a copy in Google Drive for Gemini/Workspace use:
     *  workspaces - N&T Workspaces Integration Actions API, with each user's own token
     *  off        - documents stay only in the app's storage
     */
    DRIVE_SYNC: z.enum(["off", "workspaces"]).default("off"),
    /** Base URL of the Workspaces Integration Actions API, ending in /api/actions */
    WORKSPACES_ACTIONS_URL: z.string().url().optional(),
    /** N&T Workspaces LLM gateway base URL, ending in /api/llm (chat/completions, generate, embed). Each user brings their own keys. */
    WORKSPACES_LLM_URL: z.string().url().optional(),
    /** Spreadsheet that mirrors the database (one per environment). Unset = mirror off. */
    SHEET_MIRROR_ID: z.string().optional(),
    /** Email of the dashboard user whose saved Workspaces token writes the mirror */
    SHEET_MIRROR_OWNER: z.string().email().optional(),
    /** Drive file IDs of the bid templates (Gavin's) copied into a deal's "Author workspace" folder when it turns to Pursue. Comma-separated. */
    BID_TEMPLATE_FILE_IDS: z.string().default(""),
    /** Email of the dashboard user whose Workspaces token reads the outcomes mailbox (award / no-bid notices). Unset = off. */
    OUTCOME_MAILBOX_OWNER: z.string().email().optional(),
    /** Gmail search used to find outcome notices in that mailbox */
    OUTCOME_MAIL_QUERY: z.string().default('newer_than:14d (award OR awarded OR "not selected" OR unsuccessful OR "no bid" OR cancelled OR canceled)'),
    /** Company names that mean "we won" when an award notice says "awarded to …". Comma-separated. */
    OUR_COMPANY_NAMES: z.string().default(""),

    // ---- Document storage ----
    STORAGE_BACKEND: z.enum(["postgres", "s3", "local"]).default("postgres"),
    /** Warn admins when stored documents pass this many GB (database plan size planning) */
    STORAGE_WARN_GB: z.coerce.number().min(1).default(40),
    S3_BUCKET: z.string().optional(),
    S3_ENDPOINT: z.string().url().optional(),
    S3_KMS_KEY_ID: z.string().optional(),
    LOCAL_STORAGE_DIR: z.string().default(".data/documents"),
    MAX_UPLOAD_MB: z.coerce.number().int().min(1).max(200).default(50),
    /** clamav: scan every upload with clamd before storing it */
    MALWARE_SCAN: z.enum(["off", "clamav"]).default("off"),
    CLAMAV_HOST: z.string().default("127.0.0.1"),
    CLAMAV_PORT: z.coerce.number().int().default(3310),
  })
  .superRefine((e, ctx) => {
    // `next build` evaluates modules without runtime secrets; the full checks run when the server starts.
    if (building) return;
    const prodLike = e.NODE_ENV === "production" || e.APP_ENV === "production" || e.APP_ENV === "staging";
    if (prodLike && e.AUTH_DEV_LOGIN === "true")
      ctx.addIssue({ code: "custom", path: ["AUTH_DEV_LOGIN"], message: "Dev login can never be enabled in staging or production" });
    if (e.NODE_ENV === "production" && !e.AUTH_SECRET)
      ctx.addIssue({ code: "custom", path: ["AUTH_SECRET"], message: "AUTH_SECRET is required in production" });
    if (prodLike && e.ENCRYPTION_PROVIDER !== "aws-kms" && process.env.ALLOW_LOCAL_KEY_IN_PRODUCTION !== "true")
      ctx.addIssue({ code: "custom", path: ["ENCRYPTION_PROVIDER"], message: "Use ENCRYPTION_PROVIDER=aws-kms in staging/production" });
    if (e.ENCRYPTION_PROVIDER === "aws-kms" && !e.KMS_KEY_ID)
      ctx.addIssue({ code: "custom", path: ["KMS_KEY_ID"], message: "KMS_KEY_ID is required for aws-kms" });
    if (e.ENCRYPTION_PROVIDER === "local" && !e.APP_ENCRYPTION_KEY)
      ctx.addIssue({ code: "custom", path: ["APP_ENCRYPTION_KEY"], message: "APP_ENCRYPTION_KEY is required for local encryption" });
    if (prodLike && e.FIELD_ENCRYPTION === "off")
      ctx.addIssue({ code: "custom", path: ["FIELD_ENCRYPTION"], message: "Field encryption cannot be off in staging/production" });
    if (prodLike && !/sslmode=(require|verify-ca|verify-full|no-verify)/.test(e.DATABASE_URL) && process.env.DB_ALLOW_NO_TLS !== "true")
      ctx.addIssue({ code: "custom", path: ["DATABASE_URL"], message: "Production DATABASE_URL must use TLS (sslmode=verify-full recommended)" });
    if (e.AUTH_WORKSPACES === "true" && !e.WORKSPACES_ACTIONS_URL)
      ctx.addIssue({ code: "custom", path: ["AUTH_WORKSPACES"], message: "Workspaces sign-in needs WORKSPACES_ACTIONS_URL" });
    if (e.NODE_ENV === "production" && e.AUTH_WORKSPACES !== "true")
      ctx.addIssue({ code: "custom", path: ["AUTH_WORKSPACES"], message: "Production sign-in is through N&T Workspaces: set AUTH_WORKSPACES=true" });
    if (e.DRIVE_SYNC === "workspaces" && !e.WORKSPACES_ACTIONS_URL)
      ctx.addIssue({ code: "custom", path: ["WORKSPACES_ACTIONS_URL"], message: "WORKSPACES_ACTIONS_URL is required for DRIVE_SYNC=workspaces" });
    if (e.DRIVE_SYNC === "workspaces" && !e.GDRIVE_PARENT_FOLDER_ID)
      ctx.addIssue({ code: "custom", path: ["GDRIVE_PARENT_FOLDER_ID"], message: "Set GDRIVE_PARENT_FOLDER_ID to the shared folder that holds one folder per deal" });
    if (e.WORKSPACES_LLM_URL && !e.WORKSPACES_LLM_URL.startsWith("https://") && prodLike)
      ctx.addIssue({ code: "custom", path: ["WORKSPACES_LLM_URL"], message: "Must be https" });
    if (e.WORKSPACES_ACTIONS_URL && !e.WORKSPACES_ACTIONS_URL.startsWith("https://") && prodLike)
      ctx.addIssue({ code: "custom", path: ["WORKSPACES_ACTIONS_URL"], message: "Must be https" });
    if (e.SHEET_MIRROR_ID && (!e.SHEET_MIRROR_OWNER || !e.WORKSPACES_ACTIONS_URL))
      ctx.addIssue({ code: "custom", path: ["SHEET_MIRROR_OWNER"], message: "The Workspaces sheet mirror needs SHEET_MIRROR_OWNER and WORKSPACES_ACTIONS_URL" });
    if (prodLike && e.STORAGE_BACKEND === "local")
      ctx.addIssue({ code: "custom", path: ["STORAGE_BACKEND"], message: "Use postgres or s3 for documents in staging/production" });
    if (e.STORAGE_BACKEND === "s3" && !e.S3_BUCKET)
      ctx.addIssue({ code: "custom", path: ["S3_BUCKET"], message: "S3_BUCKET is required for s3 storage" });
    if (prodLike && e.MALWARE_SCAN === "off" && process.env.ALLOW_UNSCANNED_UPLOADS !== "true")
      ctx.addIssue({ code: "custom", path: ["MALWARE_SCAN"], message: "Turn on MALWARE_SCAN=clamav in staging/production" });
  });

export const env = schema.parse(building ? { DATABASE_URL: BUILD_PLACEHOLDER_URL, ...process.env } : process.env);
export const devLoginEnabled = env.AUTH_DEV_LOGIN === "true" && env.NODE_ENV !== "production";

export const workspacesLoginEnabled = env.AUTH_WORKSPACES === "true" && !!env.WORKSPACES_ACTIONS_URL;
