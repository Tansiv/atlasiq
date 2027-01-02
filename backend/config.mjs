import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const envFile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.env");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match || match[2].startsWith("#") || process.env[match[1]] !== undefined) continue;
    const value = match[2].replace(/^(?:"([\s\S]*)"|'([\s\S]*)')$/, (_all, doubleQuoted, singleQuoted) => doubleQuoted ?? singleQuoted ?? "");
    process.env[match[1]] = value;
  }
}

export const CONFIG = {
  PORT: Number(process.env.PORT ?? 3000),
  HOST: process.env.HOST ?? "127.0.0.1",
  SESSION_SECRET: process.env.SESSION_SECRET ?? crypto.randomBytes(32).toString("hex"),
  SESSION_TTL_MS: 8 * 60 * 60 * 1000,
  REMEMBER_SESSION_TTL_MS: 30 * 24 * 60 * 1000,
  // Keep JSON bodies tightly bounded; multipart files use the separate upload cap.
  MAX_BODY_BYTES: 12 * 1024 * 1024,
  MAX_UPLOAD_MB: Number(process.env.MAX_UPLOAD_MB ?? 64),
  MAX_UPLOAD_BYTES: Number(process.env.MAX_UPLOAD_MB ?? 64) * 1024 * 1024,
  MAX_MULTIPART_BODY_BYTES: Number(process.env.MAX_UPLOAD_MB ?? 64) * 1024 * 1024 + 2 * 1024 * 1024,
  MAX_WORKSPACE_DATASET_BYTES: Number(process.env.MAX_WORKSPACE_DATASET_BYTES ?? 128 * 1024 * 1024),
  MAX_SQL_LIMIT: 500,
  MAX_SAMPLE_ROWS: 100,
  SUPABASE_URL: process.env.SUPABASE_URL ?? "",
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  PERSISTENCE_REQUIRED: String(process.env.PERSISTENCE_REQUIRED ?? "").toLowerCase() === "true"
    || process.env.NODE_ENV === "production",
  GEMINI_API_KEY: process.env.GEMINI_API_KEY ?? "",
  ASSISTANT_DATABASE_URL: process.env.ASSISTANT_DATABASE_URL ?? "",
  ASSISTANT_DATABASE_SCHEMA: process.env.ASSISTANT_DATABASE_SCHEMA ?? "",
  ASSISTANT_WORKSPACE_ID: process.env.ASSISTANT_WORKSPACE_ID ?? "",
  GEMINI_MODEL: process.env.GEMINI_MODEL ?? "gemini-2.5-flash",
  GEMINI_EMBEDDING_MODEL: process.env.GEMINI_EMBEDDING_MODEL ?? "gemini-embedding-001",
  RESEND_API_KEY: process.env.RESEND_API_KEY ?? "",
  RESEND_FROM: process.env.RESEND_FROM ?? "",
  RESEND_API_URL: process.env.RESEND_API_URL ?? "https://api.resend.com/emails",
  PUBLIC_APP_URL: process.env.PUBLIC_APP_URL ?? "",
  AI_TIMEOUT_MS: 20_000,
};
const recoveryConfig = [CONFIG.RESEND_API_KEY, CONFIG.RESEND_FROM, CONFIG.PUBLIC_APP_URL];
if (recoveryConfig.some(Boolean) && !recoveryConfig.every(Boolean)) {
  throw new Error("RESEND_API_KEY, RESEND_FROM, and PUBLIC_APP_URL must be configured together.");
}
CONFIG.PASSWORD_RECOVERY_ENABLED = recoveryConfig.every(Boolean);

if (!Number.isSafeInteger(CONFIG.MAX_WORKSPACE_DATASET_BYTES) || CONFIG.MAX_WORKSPACE_DATASET_BYTES < 1) {
  throw new Error("MAX_WORKSPACE_DATASET_BYTES must be a positive integer.");
}
if (!Number.isSafeInteger(CONFIG.MAX_UPLOAD_MB) || CONFIG.MAX_UPLOAD_MB < 1 || CONFIG.MAX_UPLOAD_MB > 1024) {
  throw new Error("MAX_UPLOAD_MB must be an integer between 1 and 1024.");
}
if (CONFIG.PERSISTENCE_REQUIRED && !CONFIG.SUPABASE_URL) {
  throw new Error("SUPABASE_URL is required when persistence is required.");
}
if (Boolean(CONFIG.SUPABASE_URL) !== Boolean(CONFIG.SUPABASE_SERVICE_ROLE_KEY)) {
  throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be configured together.");
}
if (!Number.isInteger(CONFIG.PORT) || CONFIG.PORT < 1 || CONFIG.PORT > 65535) {
  throw new Error("PORT must be an integer between 1 and 65535.");
}
if (CONFIG.SUPABASE_URL && !/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(CONFIG.SUPABASE_URL)) {
  throw new Error("SUPABASE_URL must be the HTTPS project URL from Supabase API settings.");
}
if (CONFIG.PASSWORD_RECOVERY_ENABLED) {
  let publicUrl;
  let mailUrl;
  try {
    publicUrl = new URL(CONFIG.PUBLIC_APP_URL);
    mailUrl = new URL(CONFIG.RESEND_API_URL);
  } catch {
    throw new Error("PUBLIC_APP_URL and RESEND_API_URL must be valid URLs.");
  }
  const loopbackHosts = new Set(["127.0.0.1", "localhost", "[::1]"]);
  const localTestEndpoint = process.env.NODE_ENV === "test" && loopbackHosts.has(mailUrl.hostname);
  if (publicUrl.username || publicUrl.password || publicUrl.search || publicUrl.hash
    || (process.env.NODE_ENV === "production" ? publicUrl.protocol !== "https:" : !["http:", "https:"].includes(publicUrl.protocol))) {
    throw new Error("PUBLIC_APP_URL must be a valid application origin without credentials, query, or fragment.");
  }
  if (mailUrl.href !== "https://api.resend.com/emails" && !localTestEndpoint) {
    throw new Error("RESEND_API_URL must use the official Resend endpoint.");
  }
}
if (process.env.NODE_ENV === "production" && ((process.env.SESSION_SECRET ?? "").length < 32 || process.env.SESSION_SECRET === "replace-with-strong-random-secret")) {
  throw new Error("SESSION_SECRET must contain at least 32 characters in production.");
}

export const ROLES = ["admin", "analyst", "stakeholder"];

export const ROLE_META = {
  admin: {
    label: "Admin",
    tagline: "Workspace governance, access controls, and full analytical oversight",
    accent: "#1d4ed8",
  },
  analyst: {
    label: "Analyst",
    tagline: "Advanced analysis, data quality, SQL, and stakeholder-ready reports",
    accent: "#2563eb",
  },
  stakeholder: {
    label: "Stakeholder",
    tagline: "Published analysis, clear business context, and grounded answers",
    accent: "#60a5fa",
  },
};

// The portal contract is intentionally kept server-side so a client cannot
// broaden its own navigation or workflow by editing local configuration.
// Capabilities remain the authorization boundary. These values describe the
// default experience that the frontend can render after /api/auth/me.
export const ROLE_PORTAL = {
  admin: {
    portal_id: "admin",
    portal_label: "Admin Portal",
    default_view: "overview",
    navigation: ["overview", "catalog", "sql", "reports", "assistant", "team", "audit"],
    workflows: ["govern_access", "monitor_workspace", "review_audit"],
  },
  analyst: {
    portal_id: "analyst",
    portal_label: "Analyst Workspace",
    default_view: "overview",
    navigation: ["overview", "catalog", "sql", "reports", "assistant"],
    workflows: ["prepare_data", "validate_metrics", "publish_report"],
  },
  stakeholder: {
    portal_id: "stakeholder",
    portal_label: "Stakeholder Portal",
    default_view: "overview",
    navigation: ["overview", "reports", "assistant"],
    workflows: ["read_brief", "ask_question", "share_decision_context"],
  },
};

export const ROLE_CAPABILITIES = {
  admin: new Set([
    "users:manage",
    "audit:read",
    "dataset:read",
    "dataset:upload",
    "dataset:combine",
    "dataset:delete",
    "dataset:restore",
    "sql:execute",
    "insights:generate",
    "insights:read",
    "report:generate",
    "report:read",
    "export:csv",
    "assistant:ask",
    "assistant:manage_knowledge",
  ]),
  analyst: new Set([
    "dataset:read",
    "dataset:upload",
    "dataset:combine",
    "dataset:delete",
    "sql:execute",
    "insights:generate",
    "insights:read",
    "report:generate",
    "report:read",
    "export:csv",
    "assistant:ask",
    "assistant:manage_knowledge",
  ]),
  stakeholder: new Set([
    "insights:read",
    "report:read",
    "assistant:ask",
  ]),
};
