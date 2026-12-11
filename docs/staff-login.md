# Staff login: passwords and Google

> Access model updated on 1 October 2026: Super admin, Admin and Staff with explicit module grants. See [RBAC and proposals](./rbac-and-proposals.md) for the current permission matrix, migration behaviour and proposal workflow. Older role descriptions below are historical.

Local review: http://127.0.0.1:3001/admin/login. Each account uses its email address as the username. Password login works now. CMS two-factor authentication is removed, including enrollment/challenge endpoints. The upgrade clears old authenticator secrets and signs out formerly enrolled sessions, preserving all accounts and passwords. Google may apply its own account verification policies.

Staff access remains invitation-only. An administrator creates the email and assigns member or administrator in **Team & access**. No Google account can register itself or grant itself a role. A verified Google email can claim its existing invitation without setting a password first. Setting a password through the invitation/reset link enables the password option on the same account. Disabling a staff account blocks both methods and revokes sessions.

## Enable real Google sign-in

1. Create a Google Cloud OAuth **Web application** client. Register this exact local redirect URI: `http://127.0.0.1:3001/api/auth/callback/google`. Add the final HTTPS VPS callback separately when ready.
2. Put `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` privately in `.env.development.local`. Do not paste secrets into source files or documentation. Restart the local app. The Google button appears only when both values are present.
3. For company Google Workspace identities, configure `CMS_GOOGLE_WORKSPACE_DOMAIN` with the exact domain. Google's returned hosted-domain claim must match. For individual consumer Gmail accounts, leave that variable blank and set `CMS_ALLOWED_EMAILS` to a comma-separated list of exact approved addresses. Never use `gmail.com` as a company-domain restriction.
4. Invite each permitted email through the administrator portal. A permitted domain/address alone does not create an account. Test with a permitted invited account and an uninvited account before production.

If neither restriction variable is set, **only existing administrator-created invitations/accounts** can sign in. No company domain has been guessed. The email restriction applies to password login and existing sessions too. Include the real bootstrap administrator when introducing a restriction; local fictional demo accounts will be excluded by a real company-only policy. When a Workspace domain is configured, consumer Google accounts are rejected even if individually listed; use a pure exact-address list instead if the staff team mixes consumer Gmail and Workspace accounts.

The OAuth integration follows [Better Auth's Google provider documentation](https://better-auth.com/docs/authentication/google). Only identity scopes are requested; this does not grant the website access to staff Gmail inboxes. The local verification suite uses locally signed token fixtures with a substituted signing-key lookup to test account linking, signature/audience validation and access policies. It does not prove that your real Google Cloud credentials and callback configuration work; that final check requires those credentials.

## Email delivery

Staff access is invitation only, and the Studio sends five emails. Each has an HTML and a plain-text version, with no images or tracking.

| Email | Sent when | Link |
| --- | --- | --- |
| Invitation | An administrator invites someone in **Team & access**. Names the inviter and the role (Member or Administrator). | 7 days, single use |
| Resent invitation | An administrator presses **Resend invite**, or invites a pending email again. Earlier invitation links stop working. | 7 days, single use |
| Password link from an administrator | **Send password link** on an active account. | 1 hour, single use |
| Forgot password | Someone uses **Forgot your password?** on the sign-in page. | 1 hour, single use |
| Password changed | A password is reset from a link or changed in **Account security**. Accepting an invitation does not send it. | None |

Rules the Studio enforces:

- A new account shows as **Invited** until its owner sets a password or signs in with Google, then **Active**. Disabled accounts show as **Disabled**.
- Issuing a new link removes that person's older links, so only the newest one works.
- Disabled accounts and addresses outside `CMS_ALLOWED_EMAILS` / `CMS_GOOGLE_WORKSPACE_DOMAIN` never receive links. Disabling an account removes its outstanding links.
- **Forgot your password?** always shows the same message, whether or not the email belongs to staff, so it cannot be used to find out who works here. Each account gets at most 3 of these emails per 15 minutes.
- If an invitation cannot be delivered, the account is still created, the administrator sees why, and **Resend invite** retries once the settings are fixed. Failed sends never leave a working link behind.
- Expired or used links open a page that explains what happened and offers a new link. Invited staff are told to ask their administrator to resend the invitation.
- Administrators can use **Send test email** (to their own address) to check delivery. The dashboard warns administrators when email settings are incomplete.

Modes, set with `CMS_MAIL_MODE`:

- `local` (default): nothing is emailed. Messages are saved on the server and administrators open them in **Team & access → Local mail**, then copy the link to the person.
- `resend`: messages are delivered through Resend. Set `CMS_MAIL_FROM` (a sender on a domain verified in Resend, for example `NammaOffice Studio <no-reply@notify.nammaoffice.com>`), `RESEND_API_KEY` (a sending-only key limited to that domain) and optionally `CMS_MAIL_REPLY_TO` (for example `info@nammaoffice.com`). Restart the Studio after changing them, then use **Send test email**.

Links point to `BETTER_AUTH_URL`, so use the final HTTPS domain before emailing real staff. Links to a bare IP address over plain HTTP tend to land in spam. Google sign-in is separate from email delivery; when it is enabled, invitations mention that the invited address can also be used with Google. OAuth secrets and mail credentials stay server-side.

## Franchise contact update

Automatic franchise enquiry notifications have been removed. The franchise page has no submission form; WhatsApp, telephone and `mailto:` links open the visitor's chosen app. The retired `/api/franchise` POST endpoint returns HTTP 410 and neither stores submissions nor sends mail. Existing enquiry records remain available to administrators as history. Staff invitation/password-reset mail is independent and remains supported.
