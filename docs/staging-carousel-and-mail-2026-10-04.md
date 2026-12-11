# Carousel poster fit and email delivery — 4 October 2026

Target: `https://staging.nammaoffice.com`.

## Behavior

- The original background-image carousel remains active when a homepage poster is configured. Navigation, pause/resume and decoded-image transitions work in both modes.
- Hover pauses only for mouse input, so mobile taps cannot leave autoplay paused after selecting Resume.
- The complete poster fits between the fixed header and the bottom of the first viewport. Portrait, landscape and square images preserve their proportions. Compact mobile copy, one-row booking links and reserved carousel controls leave the remaining space for artwork. A right gutter prevents the existing chat button from covering artwork on short landscape screens.
- Resend is the sole external mail service for staff invitations, password links, password-change notices and proposal submission/decision messages. Existing templates, module heads, notification-copy recipients and signed-in approval rules are unchanged. Local outbox mode remains available for development.
- Proposal retries retain stable delivery keys, a 23-hour deadline and transport configuration binding. Expired windows, changed configuration and uncertain delivery require review before another send.

## Email configuration

Staging already uses Resend. Keep its private `RESEND_API_KEY`, verified sender and optional reply-to address in the server environment, with the same settings for the web and worker services. See [mail setup](./mail-delivery.md).

Migration `015-mail-delivery-transport.sql` adds delivery mode/configuration binding, a fixed retry deadline and an operator-review flag to the outbox. Migration `016-resend-only-mail.sql` restricts the recorded delivery modes to Resend and the local development outbox on existing installations. It sends no emails. Historical attempted records without transport metadata are held for review if retried. Staging's notification outbox was empty at the original carousel deployment check.

## Existing carousel verification

The following checks were completed for the earlier carousel deployment and do not establish validation of the subsequent mail cleanup:

- Twelve browser scenarios passed, covering six viewport sizes, three artwork proportions, original background navigation, delayed/failed image decoding, complete artwork without covering controls, and desktop/touch autoplay.
- The live admin audit showed the existing poster was archived by its administrator at 18:21 UTC on 3 October, before that deployment. Its publication state was preserved. The page therefore used the ordinary carousel; poster layouts were verified with isolated fixtures and the actual uploaded artwork locally.
- Live homepage checks passed for all 95 images. All 16 existing account access records remained unchanged.
- The delivery metadata migration and all four new outbox columns were verified on staging without contacting an email provider.

## Mail cleanup release

Deployed release: `/srv/nammaoffice-releases/20261004-resend-only`.

The production build, TypeScript check and focused lint passed. Unit tests: 67 passed and four existing Redis-dependent tests skipped. All 91 isolated notification queue checks passed, including Resend retries and stable delivery keys. The schema migration passed on the local verification database. Staging deployment passed: the web and worker use valid Resend configuration, the database enforces the supported mail modes, all 717 release source files matched local checksums, all 16 pre-existing account access records were preserved, and the home page, login page and health endpoint returned HTTP 200. No real email delivery is claimed by local mock tests.

Keep the outbox delivery metadata when restoring an older release. Reconcile any uncertain unsent notifications before running a worker that cannot enforce transport binding and retry deadlines.
