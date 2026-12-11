import {isPortalDemoEmail} from "../portal/demo";
import { promises as fs } from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { dataDir,baseURL } from "./config";

// Staff email for NammaOffice Studio. Local outbox and Resend share the
// same templates and workflow entry points. Errors always reach the caller.
export type MailKind = "invite" | "reset-admin" | "reset" | "password-changed" | "test";
export type MailVars = { name: string; email: string; url?: string; inviter?: string; role?: "super_admin" | "admin" | "member"; resent?: boolean; google?: boolean; changedAt?: Date; signInURL?: string };
export type MailMessage = { subject: string; text: string; html: string };
export class MailError extends Error {
  readonly retryable: boolean;
  readonly retryAfterMs?: number;
  readonly requiresReview: boolean;
  constructor(message: string, options: { retryable?: boolean; retryAfterMs?: number; requiresReview?: boolean } = {}) {
    super(message); this.name = "MailError";
    this.retryable = options.retryable ?? true;
    this.retryAfterMs = options.retryAfterMs;
    this.requiresReview = options.requiresReview ?? false;
  }
}

type Env = Record<string, string | undefined>;
export function mailSettings(env: Env = process.env) {
  const mode = env.CMS_MAIL_MODE || "local";
  if (mode !== "local" && mode !== "resend") return { mode, problem: "CMS_MAIL_MODE must be local or resend. Staff emails cannot be sent." };
  if (mode === "resend" && (!env.CMS_MAIL_FROM || !env.RESEND_API_KEY)) return { mode, problem: `Email delivery is set to Resend, but ${!env.CMS_MAIL_FROM ? "CMS_MAIL_FROM" : "RESEND_API_KEY"} is missing. Invitations and password links cannot be sent.` };
  return { mode, problem: null as string | null };
}

const escape = (value: string) => value.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const roleName = (role?: string) => role === "super_admin" ? "Super admin" : role === "admin" ? "Admin" : "Staff";
const firstName = (name: string) => name.trim().split(/\s+/)[0] || "there";
const when = (date: Date) => `${date.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} IST`;

type Block = { brand?: string; heading: string; paragraphs: string[]; button?: { label: string; url: string }; notes: string[]; footer: string };
export function mailLayout(b: Block): { text: string; html: string } {
  const font = "font-family:Arial,Helvetica,sans-serif;";
  const brand=b.brand||"Studio",logo=new URL("/images/logo.png",baseURL()).href;
  const p = (t: string) => `<p style="margin:0 0 16px;${font}font-size:16px;line-height:1.6;color:#1A1817;">${escape(t)}</p>`;
  const note = (t: string) => `<p style="margin:0 0 10px;${font}font-size:14px;line-height:1.5;color:#5C5852;">${escape(t)}</p>`;
  const button = b.button ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;"><tr><td style="border-radius:8px;background:#B8553A;"><a href="${escape(b.button.url)}" style="display:inline-block;padding:14px 26px;${font}font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:8px;">${escape(b.button.label)}</a></td></tr></table>` : "";
  const fallback = b.button ? `<p style="margin:0 0 10px;${font}font-size:13px;line-height:1.5;color:#5C5852;">If the button does not work, copy this link into your browser:<br><a href="${escape(b.button.url)}" style="color:#B8553A;word-break:break-all;">${escape(b.button.url)}</a></p>` : "";
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escape(b.heading)}</title></head><body style="margin:0;padding:0;background:#FAF7F0;"><div style="display:none;max-height:0;overflow:hidden;">${escape(b.paragraphs[0] || b.heading)}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FAF7F0;"><tr><td align="center" style="padding:32px 16px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #E5E1D6;border-radius:12px;"><tr><td style="padding:28px 32px 4px;${font}font-size:22px;font-weight:bold;color:#1A1817;">${b.brand==="Opportunities"?`<img src="${escape(logo)}" width="190" height="32" alt="NammaOffice" style="display:block;max-width:100%;height:auto;">`:"NammaOffice"}<p style="margin:12px 0 0;font-size:12px;font-weight:normal;color:#5C5852;">${escape(brand)}</p></td></tr><tr><td style="padding:16px 32px 8px;"><h1 style="margin:0 0 18px;${font}font-size:22px;line-height:1.3;color:#1A1817;">${escape(b.heading)}</h1>${b.paragraphs.map(p).join("")}${button}${b.notes.map(note).join("")}${fallback}</td></tr><tr><td style="padding:16px 32px 28px;border-top:1px solid #E5E1D6;${font}font-size:12px;line-height:1.5;color:#7a848b;">${escape(b.footer)}</td></tr></table></td></tr></table></body></html>`;
  const text = [b.heading, "", ...b.paragraphs.flatMap(t => [t, ""]), ...(b.button ? [`${b.button.label}: ${b.button.url}`, ""] : []), ...b.notes, "", b.footer, "", "NammaOffice "+brand].join("\n");
  return { text, html };
}
const layout = mailLayout;

export function renderMail(kind: MailKind, v: MailVars): MailMessage {
  const hi = `Hi ${firstName(v.name)},`;
  if (kind === "invite") {
    const ability = v.role === "super_admin" ? "You can manage administrators, staff and all workspace modules." : v.role === "admin" ? "You can manage settings within the modules assigned by your super admin." : "Your super admin grants access to the workspace modules you need.";
    return { subject: v.resent ? "Your new NammaOffice Studio invitation" : "You're invited to NammaOffice Studio", ...layout({
      heading: "Join NammaOffice Studio",
      paragraphs: [hi, `${v.inviter || "An administrator"} has invited you to NammaOffice Studio, where the team manages the NammaOffice website. Your role is ${roleName(v.role)}. ${ability}`, `Set your password to finish setting up your account. Your username is ${v.email}.`],
      button: { label: "Set your password", url: v.url! },
      notes: ["This link works for 7 days and can be used once.", ...(v.resent ? ["It replaces any earlier invitation link, which no longer works."] : []), ...(v.google ? ["You can also sign in with Google using this email address."] : [])],
      footer: "If you were not expecting this invitation, you can ignore this email.",
    }) };
  }
  if (kind === "reset-admin") return { subject: "Set a new password for NammaOffice Studio", ...layout({
    heading: "Set a new password",
    paragraphs: [hi, "An administrator sent you a link to set a new password for your NammaOffice Studio account. Your current password keeps working until you set a new one."],
    button: { label: "Set a new password", url: v.url! },
    notes: ["This link works for 1 hour and can be used once."],
    footer: "If you did not expect this, you can ignore this email or let your administrator know.",
  }) };
  if (kind === "reset") return { subject: "Reset your NammaOffice Studio password", ...layout({
    heading: "Reset your password",
    paragraphs: [hi, "We received a request to reset the password for your NammaOffice Studio account."],
    button: { label: "Reset password", url: v.url! },
    notes: ["This link works for 1 hour and can be used once."],
    footer: "If you did not request this, you can ignore this email. Your password will not change.",
  }) };
  if (kind === "password-changed") return { subject: "Your NammaOffice Studio password was changed", ...layout({
    heading: "Your password was changed",
    paragraphs: [hi, `The password for your NammaOffice Studio account (${v.email}) was changed on ${when(v.changedAt || new Date())}. For your security, your other signed-in sessions were signed out.`, "If this wasn't you, contact your administrator straight away."],
    ...(v.signInURL ? { button: { label: "Sign in", url: v.signInURL } } : {}),
    notes: [],
    footer: "You are receiving this because it affects the security of your staff account.",
  }) };
  return { subject: "NammaOffice Studio test email", ...layout({
    heading: "Email delivery is working",
    paragraphs: [hi, `This is a test email from NammaOffice Studio, sent on ${when(new Date())}. Invitations and password links can reach your team.`],
    notes: [],
    footer: "An administrator sent this test from Team & access.",
  }) };
}

// Transient provider failures are retried once with the same idempotency key, so a
// retry never produces a second email.
async function deliver(to: string, message: MailMessage, idempotencyKey: string, env: Env) {
  const { Resend } = await import("resend");
  const resend = new Resend(env.RESEND_API_KEY, env.RESEND_BASE_URL ? { baseUrl: env.RESEND_BASE_URL } : undefined);
  const fetchRequest = resend.fetchRequest.bind(resend);
  resend.fetchRequest = <T>(path: string, options = {}) => fetchRequest<T>(path, { ...options, signal: AbortSignal.timeout(20000) });
  const payload = { from: env.CMS_MAIL_FROM!, to: [to], subject: message.subject, html: message.html, text: message.text, ...(env.CMS_MAIL_REPLY_TO ? { replyTo: env.CMS_MAIL_REPLY_TO } : {}) };
  for (let attempt = 0; ; attempt++) {
    const result = await resend.emails.send(payload, { idempotencyKey });
    if (!result.error) {
      const id = result.data?.id;
      if (typeof id === "string" && id.trim()) return id;
      // The provider may have accepted this request. Do not record a successful
      // delivery or issue another send without a verifiable provider receipt.
      throw new MailError("Email delivery could not be confirmed. Ask the mail administrator to check the Resend log before sending again.", { retryable: false, requiresReview: true });
    }
    const status = result.error.statusCode;
    if (attempt === 0 && (status === null || status === 429 || status >= 500)) { await new Promise(r => setTimeout(r, 1000)); continue; }
    throw new MailError(`Email delivery failed: ${result.error.message || "the email provider rejected the message"}`);
  }
}

export async function sendMail(kind: MailKind, vars: MailVars, options: { key?: string; env?: Env } = {}) {
  return sendMailMessage(kind, vars.email, renderMail(kind, vars), { ...options, url: vars.url });
}

export async function sendMailMessage(kind: string, email: string, message: MailMessage, options: { key?: string; env?: Env; url?: string } = {}) {
  const env = options.env ?? process.env, settings = mailSettings(env);
  if (settings.problem) throw new MailError(settings.problem, { retryable: false });
  const idempotencyKey = `${kind}-${createHash("sha256").update(options.key ?? randomUUID()).digest("hex").slice(0, 40)}`;
  if (settings.mode === "local" || isPortalDemoEmail(email)) {
    const dir = path.join(env.CMS_DATA_DIR || dataDir(), "mail");
    try {
      await fs.mkdir(dir, { recursive: true, mode: 0o700 });
      // A durable outbox retry uses the same filename and cannot create a second message.
      const file = options.key ? `${idempotencyKey}.json` : `${Date.now()}-${randomUUID()}.json`;
      try {
        await fs.writeFile(path.join(dir, file), JSON.stringify({ kind, to: email, subject: message.subject, url: options.url, text: message.text, createdAt: new Date().toISOString() }), { mode: 0o600, flag: "wx" });
      } catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
    } catch { throw new MailError("Email delivery failed: the local outbox could not be written."); }
    return { mode: "local" as const, id: null };
  }
  return { mode: "resend" as const, id: await deliver(email, message, idempotencyKey, env) };
}
