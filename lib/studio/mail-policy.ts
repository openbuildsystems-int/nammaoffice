import { createHash } from "node:crypto";
import { dataDir } from "./config";

/** Bind an uncertain delivery to the transport and deduplication window it started with. */
export function mailDeliveryPolicy(env: NodeJS.ProcessEnv = process.env) {
  const mode = env.CMS_MAIL_MODE || "local";
  // Resend documents 24 hours. Preserve the existing local-outbox retry ceiling.
  const retryWindowMs = 23 * 60 * 60 * 1000;
  const identity = mode === "local"
    ? [mode, env.CMS_DATA_DIR || dataDir()]
    : [mode, env.CMS_MAIL_FROM?.trim(), env.CMS_MAIL_REPLY_TO?.trim(),
      env.RESEND_API_KEY, env.RESEND_BASE_URL || "https://api.resend.com"];
  return { mode, retryWindowMs, transport: createHash("sha256").update(JSON.stringify(identity)).digest("hex") };
}
