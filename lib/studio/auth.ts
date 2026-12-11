import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { allowedStaffEmail, googleSignInEnabled } from "./identity";
import { pool } from "./db";
import { baseURL, trustedOrigins } from "./config";
import { markActivated, passwordChanged, selfServiceReset } from "./staff-mail";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "./password-policy";

export const auth = betterAuth({
  appName: "NammaOffice Studio",
  baseURL: baseURL(),
  secret: process.env.BETTER_AUTH_SECRET,
  database: pool,
  trustedOrigins: trustedOrigins(),
  socialProviders: googleSignInEnabled() ? { google: {
    clientId: process.env.GOOGLE_CLIENT_ID!, clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
    disableSignUp: true, prompt: "select_account", accessType: "online",
    hd: process.env.CMS_GOOGLE_WORKSPACE_DOMAIN?.trim() || undefined,
    mapProfileToUser: async (profile) => {
      if(profile.email_verified !== true || !allowedStaffEmail(profile.email)) throw new APIError("FORBIDDEN", {message:"Use your invited staff Google account."});
      const {rows:[staff]}=await pool.query('SELECT id FROM "user" WHERE lower(email)=$1 AND disabled=false AND role IN (\'super_admin\',\'admin\',\'member\')',[profile.email.toLowerCase()]);
      if(!staff)throw new APIError("FORBIDDEN", {message:"Ask an administrator to invite your staff email first."});
      return {email:profile.email.toLowerCase()};
    },
  }} : {},
  // Only administrators can create local accounts. Google's verified email can
  // therefore claim an invitation without first setting a local password.
  account: { accountLinking: { enabled:true, trustedProviders:["google"], requireLocalEmailVerified:false, allowDifferentEmails:false } },
  onAPIError: { errorURL: "/admin/login" },
  emailAndPassword: {
    enabled: true,
    minPasswordLength: MIN_PASSWORD_LENGTH,
    maxPasswordLength: MAX_PASSWORD_LENGTH,
    // HTTP sign-up is blocked at the auth handler. Only trusted setup/admin
    // services can call the server API to create invited staff accounts.
    disableSignUp: false,
    autoSignIn: false,
    revokeSessionsOnPasswordReset: true,
    // Self-service "Forgot password". Invitations and admin-sent links are issued in
    // staff-mail.ts, where delivery failures reach the administrator.
    sendResetPassword: async ({ user, url, token }) => { await selfServiceReset(user, url, token); },
    onPasswordReset: async ({ user }) => { await passwordChanged(user.id, { firstPasswordPossible: true }); },
  },
  user: { additionalFields: {
    role: { type: "string", defaultValue: "member", input: false },
    disabled: { type: "boolean", defaultValue: false, input: false },
  } },
  databaseHooks: { session: { create: { before: async (session) => {
    const { rows: [user] } = await pool.query('SELECT disabled,email FROM "user" WHERE id=$1', [session.userId]);
    if (!user || user.disabled || !allowedStaffEmail(user.email)) throw new APIError("FORBIDDEN", { message: "This account is disabled. Contact an administrator." });
    return { data: session };
  }, after: async (session) => { await markActivated(session.userId); } } } },
  session: { expiresIn: 60 * 60 * 12, updateAge: 60 * 30, cookieCache: { enabled: false } },
  rateLimit: { enabled: true, storage: "database", window: 60, max: 60, customRules: {
    "/sign-in/email": { window: 900, max: 10 },
    "/request-password-reset": { window: 900, max: 5 },
  } },
  advanced: { useSecureCookies: baseURL().startsWith("https://") },
});
