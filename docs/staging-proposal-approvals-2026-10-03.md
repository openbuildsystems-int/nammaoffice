# Staging proposal approvals — 3 October 2026

> Policy update: the historical independent-review requirements below are superseded for admin and super admin authors/generators. They can now explicitly approve their own proposals; employee self-review remains prohibited. See the [current proposal workflow](./proposal-approval-workflow.md).

Target: `https://staging.nammaoffice.com`.

## Delivered behavior

- Every module supports multiple existing account holders as heads, plus configurable notification-copy addresses. These assignments do not change the existing module grants or global role hierarchy. Approval emails are currently implemented for proposals.
- Generation and regeneration submit the exact version for review and queue notifications in the same transaction. Only independent, assigned, active proposal heads can approve or reject. Global administrator status alone does not bypass this check.
- Rejection requires feedback. Approval notes and plain-text discussion comments remain attached to their version. Comment retries are idempotent, and competing decisions or stale versions cannot overwrite each other.
- Email links retain their exact proposal destination through password login, Google callbacks and password recovery. Redirect destinations use a narrow internal allowlist.
- A durable background outbox handles retries and expired worker leases. Removed recipients and obsolete versions are checked before delivery; stable provider keys protect retries against duplicate sends. Old ambiguous attempts require operator review.
- Proposal settings and Team & access both expose reviewer configuration. The review screen shows assigned heads, delivery counts and discussion. The displayed document and open decision dialog stay bound to the version under review when another version arrives.

## Existing data and configuration

Migrations `013-module-heads-and-notifications.sql` and `014-proposal-comments.sql` are additive. Existing active administrators become the initial proposal heads; earlier decision notes become discussion comments. Existing proposal statuses, accounts, module grants, public content and homepage posters are preserved. No historical notification emails are queued.

At the pre-deployment check, staging had one activated super admin and one unactivated administrator. A creator cannot review their own proposal, so another account must activate and be assigned before that super admin can submit their own new proposal. The requested approver names and extra notification addresses have not yet been supplied; no additional people were assigned automatically.

## Validation

- Local and staging production builds, TypeScript and focused lint passed. Unit suite: 67 passed; 4 pre-existing Redis-dependent tests skipped.
- Existing proposal/RBAC HTTP suite: 115 checks.
- New workflow HTTP suite: 109 checks, including assignment/grant revocation during an in-flight decision.
- Durable queue integration: 49 checks. It uses a temporary schema in the isolated verification database and a private local outbox. No real emails are sent by verification.
- Seven distinct browser scenarios passed. Coverage includes module configuration, submission, comment retry, sign-in from an email link, approval/rejection and concurrent regeneration. Visual review covers 1440px, 390px and 320px layouts.

## Release operations

Release directory: `/srv/nammaoffice-releases/20261003-proposal-approvals`.
Previous release: `/srv/nammaoffice-releases/20261002-homepage-images`.
Backup directory: `/srv/nammaoffice-backups/20261003-before-proposal-approvals`.

The private backup contains database dumps, original image identifiers, environment configuration and the pre-deployment access snapshot. Staging uses the existing configured Resend transport. Verification messages use only a local outbox or provider stub; live smoke checks do not generate proposals, post comments, make decisions or send test email.

Rollback can restore the saved web/worker images and previous release symlink without removing the additive workflow tables. Keep the durable notification rows for investigation; do not replay ambiguous sends after the provider's idempotency window without checking their delivery status.
