# Studio email delivery

Resend delivers staff invitations, password links, password-change notices, the Team & access test email, and proposal submission/approval/rejection notifications. Approval decisions still happen inside Studio after sign-in; receiving an email does not grant account or approval access.

## Configuration

Keep the real values in the private server environment file, outside Git. Apply the same mail settings to both the `web` and `worker` services.

```dotenv
CMS_MAIL_MODE=resend
CMS_MAIL_FROM="NammaOffice Studio <no-reply@your-verified-domain.example>"
CMS_MAIL_REPLY_TO="office@your-domain.example"
RESEND_API_KEY=
```

The empty key above is intentional. Configure a Resend API key privately and use a sender on a domain verified in the Resend account. `CMS_MAIL_REPLY_TO` is optional. Staging already uses Resend; retain its existing private credentials and sender settings.

After changing configuration, restart both services with the new environment. An administrator can use **Team & access → Send test email** to check delivery to their own account. Confirm its arrival and inspect the Resend delivery log. This action sends a real email.

`CMS_MAIL_MODE=local` is available for development and writes a private local outbox without sending mail. Only `local` and `resend` are supported. There is no automatic fallback to a different delivery mode.

## Delivery and retries

The shared Resend adapter sends both HTML and plain-text versions, including the configured reply-to address. It supplies a stable idempotency key for each delivery and allows one immediate retry after a transient failure, using the same key. Each HTTP attempt has a 20-second deadline. A success response must contain a nonempty Resend message ID. If it does not, the notification requires operator review and is not marked sent or automatically retried. Provider acceptance is distinct from inbox delivery; use Resend's delivery log when investigating a missing message.

The durable proposal outbox has a **23-hour** retry deadline from the first attempt. It binds that attempt to its delivery mode and transport configuration, including the sender, reply-to address, API key and API endpoint. A configuration change does not silently start another delivery attempt for an uncertain message. Manual retry does not reset the deadline.

The proposal worker retries failed deliveries in the background. An expired deadline, a changed transport, or an older attempted delivery without transport metadata requires operator review. Check the Resend delivery log before arranging another send. Missing mail configuration does not consume a queued proposal's first attempt. Notifications for superseded versions or recipients who are no longer eligible are cancelled before sending.

Invitations and account-security emails use the shared adapter directly. Their initiating action reports a failure when delivery fails; these emails are not part of the durable proposal queue.

## Local verification

```sh
node --import tsx --test tests/mail.test.ts
```

The mail tests cover templates, local outbox files, required configuration, Resend payloads, reply-to addresses, stable idempotency keys and immediate retries through a local HTTP fixture. The isolated integration checks in `scripts/studio/test-proposal-notifications.ts` cover the durable proposal outbox. Never use real recipients or production credentials in test fixtures.
