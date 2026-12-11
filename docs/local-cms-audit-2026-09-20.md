# NammaOffice local CMS audit — 20 September 2026

Follow-up: [local fixes and Docker verification](local-cms-fixes-2026-09-20.md). The findings below record the original audit baseline.

**Verdict: the core CMS works in the tested flows, but the application is not ready for a bug-free or pixel-perfect sign-off.** There are reproducible issues affecting unsaved edits, lead delivery, navigation freshness and accessibility, plus configuration and integration work before a server migration.

This was an audit, not a remediation or deployment pass. Application source was not changed during this audit. Missing dependencies were restored using the existing lockfile, and the local database/web/worker were restarted. All existing working-tree changes were preserved. No commit, push, deployment, DNS change, live Blob access, real email or Zoho submission was performed. Mutating probes and recovery tests used separate local verification databases. The review website remains at http://127.0.0.1:3001/.

**Fresh verification evidence**

| Check | Result and limits |
| --- | --- |
| Locked dependency installation | `npm ci` completed; lockfile unchanged. Native runtime Node 24.11.1. |
| Production build and TypeScript | Passed in `npm run cms:verify`. |
| Unit tests | 41 passed; four optional tests for the retired Redis implementation skipped. |
| CMS HTTP regression checks | 112 passed. |
| Google identity policy fixtures | 11 passed with locally signed tokens; not a real Google OAuth flow. |
| Location/SEO HTTP checks | 43 passed. |
| Existing browser regression suite | All 19 scenarios passed, including all eight Resources visibility combinations, permissions, publishing, scheduling, media/cropping and responsive admin behavior. |
| Broader browser/accessibility audit | 62 page/viewport combinations. Public widths 320, 390, 768 and 1440 px; admin widths 320, 390 and 1440 px; additional public forms at 390 and 1440 px. No document horizontal overflow, browser JavaScript errors or broken loaded images in these scans. Accessibility findings below remain. |
| Public route crawl | All 49 sitemap/additional public routes returned 200 after expected redirects and contained one H1. Includes current published articles and centres; does not prove every possible future content value is safe visually. |
| Backup/restore | Fresh encrypted backup restored into a separate database/media directory. Matched 47 entries, 110 revisions, 10 media records, seven accounts, and verified all 30 media files byte-for-byte. |
| Small concurrency smoke test | 20 production-server homepage requests, four concurrent, all 200; median 35 ms and p95 71 ms on this machine. This is not a VPS capacity or sustained-load measurement. |
| Dependency audit | npm reported zero known vulnerabilities for the lockfile at audit time; not a security guarantee. |
| Lint | No errors; eight existing warnings in DateTimePicker, Radio and the legacy service-worker files. |
| Linux container verification | Not rerun: Docker daemon unavailable. Previous container results are historical, not current acceptance evidence. |

The browser audit blocked external hosts. Maps, analytics and embedded video playback were consequently not validated. Screenshots were inspected for the public hero, a scrolled mobile location page and the mobile editor; there is no approved pixel-reference set to compare every page against. Chromium is the browser used for fresh automation; real Safari/iPhone, Firefox and Android device acceptance remains pending.

**Confirmed findings and required work**

| Priority | Finding | Evidence, impact and acceptance criteria |
| --- | --- | --- |
| P1 — before client use | Unsaved edits can be lost when using the CMS sidebar | The editor waits two seconds before autosaving and its `beforeunload` handler does not protect client-side navigation. In the isolated probe, changing a saved blog title then clicking News after 88 ms produced no confirmation and left the original title in the database. Protect all internal exits, including sidebar/back/sign-out, and preserve or explicitly discard pending/in-flight edits. Verify with immediate navigation, slow saves and failed saves. See [EntryManager](../components/studio/EntryManager.tsx) around lines 45–46 and [Shell](../components/studio/Shell.tsx). |
| P1 — lead-loss risk | Franchise enquiry can report success when email delivery fails | With Resend mocked to return HTTP 422, the route returned HTTP 200 with `{success:true}`. The SDK error result is not checked. There is also no durable enquiry record to recover this rejected submission. Check provider errors, present a truthful retry state, and decide whether to persist leads or queue delivery with duplicate protection. Test provider rejection, timeout and retry without sending test mail to real recipients. See [email helper](../lib/email.ts), lines 11–19 and [franchise route](../app/api/franchise/route.ts), lines 27–33. |
| P1 — migration blocker | Docker web environment omits the Zoho settings | `compose.yml` passes CMS/auth/mail settings but none of `ZOHO_FORM_URL_BOOKINGS`, `ZOHO_FORM_URL_COMPANY`, `ZOHO_FORM_URL_USER`, `ZOHO_FORM_URL_VENDOR`, `ZOHO_FORM_URL_SERVICE_REQUEST` or the optional upload endpoint. `.dockerignore` excludes `.env*`, so a container started from this template does not inherit the Mac's working values. Required form handlers return misconfiguration/delivery errors when their URL is absent. Wire the settings into the web service and test every form against controlled local/staging providers; database health alone is insufficient. See [Compose](../compose.yml), lines 27–47, and [Zoho helper](../lib/zoho.ts). |
| P2 — before launch | Franchise email content permits HTML injection | The same mocked-delivery probe confirmed that an HTML link supplied in the message was copied into the email unchanged. Name/city/other fields are also interpolated into the HTML template. This is email-content injection, not evidence of a CMS script-execution exploit. Escape all user values using the existing rendering helpers and validate types/lengths/email. See [franchise route](../app/api/franchise/route.ts), lines 13–24. |
| P2 — freshness | An already-open browser can retain outdated Resources menus | In the isolated probe, all resource publication pointers were removed after the homepage had loaded. Client-side navigation to Franchise still showed Resources; a full reload hid it. The server-side rule is correct on a fresh page load, but its result is stored in the shared layout. Define and implement a bounded refresh policy for navigation/focus without frequent polling or Blob reads, then repeat publish/archive tests in a browser that was already open. See [main layout](../app/(main)/layout.tsx), lines 15–26. |
| P2 — accessibility | Text contrast and the article editor need correction | axe reported `color-contrast` and `aria-input-field-name`. Examples: muted admin text at 4.06:1 on the page background; the homepage testimonial counter at 4.36:1; the header New badge at 3.78:1. The rich-text input `.tiptap` has no accessible name. Adjust the affected colors and give the editor a persistent accessible label, then rerun accessibility checks and keyboard/screen-reader review. See [Studio styles](../components/studio/studio.css), [Testimonials styles](../components/sections/Testimonials.module.css), and [RichText](../components/studio/RichText.tsx), lines 8–11. |
| P2 — keyboard access | Mobile navigation does not contain keyboard focus | On a 390 px viewport, opening the overlay, tabbing to its first link, and pressing Shift+Tab moved focus to the background Open menu button while the overlay remained open. Provide dialog semantics, appropriate initial focus, a focus trap/background inertness, Escape handling and focus restoration. See [Header](../components/layout/Header.tsx), overlay beginning around line 359. |

P1 indicates a data/lead-loss risk or migration blocker. P2 items should be completed before final acceptance. These are independent of the intentional decisions to remove CMS amenity customization and CMS two-factor authentication.

**Operational risks and configuration still pending**

- **Real staff sign-in:** Google client ID/secret and company email/domain restrictions are not configured locally. Invitation-only password login works; unrestricted public signup remains blocked. Test the actual Google project, callback URL, an invited approved account, an uninvited account and a disabled account after the real settings are supplied. Decide the exact approved addresses or Workspace domain; a generic `gmail.com` rule is not a company policy.
- **Actual email delivery:** CMS mail is in local-outbox mode; Resend key and sender are absent in the review environment. Test real invitations, password resets and enquiries with approved recipients after sender verification. This audit did not send messages.
- **Public form robustness:** The legacy form handlers do not have the CMS's consistent request limits/throttling, and Zoho helper fetches have no explicit request deadline. Review spam protection, body/attachment limits, field validation and timeouts. Actual Zoho record creation, upload attachment retention, response contracts and provider outages remain untested here.
- **Production data:** Import a fresh, reconciled copy of live content. The repository logos and fictional local demo entries/accounts are review fixtures, not a production export. Do not migrate the review database wholesale. Reconcile logo counts, originals, crops, URLs and redirects before cutover.
- **Disk and backups:** Current backup correctness passed, but both backup and restore checksum code read individual files—including the database dump—fully into memory. Backup creation also holds a copied snapshot and tar archive. Stream large-file hashing and budget temporary disk/memory before growth. Revision/media retention is unbounded and images retained by history cannot be permanently deleted from the portal; choose a deliberate retention policy and monitor disk usage. See [backup](../scripts/studio/backup.ts), line 13, and [restore](../scripts/studio/restore.ts).
- **Server readiness:** Verify Linux builds and worker restart recovery again, persistent volumes/permissions, the real reverse proxy and trusted client-IP behavior, HTTPS/DNS, secret storage, an off-server encrypted backup destination, restore runbooks and uptime/disk/worker monitoring. The public health endpoint checks the database; it does not certify mail, forms or worker health.
- **Capacity and availability:** A single VPS remains a single point of failure. Local latency is encouraging but does not establish capacity for uploads, image processing, backups and visitor traffic together. Choose and test the actual VPS before claiming an availability target.
- **Browser and visual acceptance:** Test real Safari/iPhone and Android, keyboard-only flows, zoom, long article titles/company names, and image/poster aspect ratios with approved client content. External maps and video playback need a normal-network check. Pixel-perfect approval requires agreed screenshots/design references and client review.

**Suggested order**

1. Fix unsaved-edit navigation and truthful lead-delivery handling; add focused regression cases for the reproduced failures.
2. Complete form environment wiring, input escaping, validation, timeouts and abuse controls.
3. Correct menu freshness and accessibility issues; rerun the broader local scans.
4. Configure approved real Google/email identities and test integrations, then rehearse Linux recovery and migration with clean production data.
5. Complete device/visual acceptance and a staging readiness review before separately authorizing any deployment.

**Private local evidence**

Results and screenshots are ignored by Git under `.local/`: `audit-2026-09-20-verification.log`, `audit-2026-09-20-unit.log`, `audit-2026-09-20-lint.log`, `audit-2026-09-20-dependencies.json`, `audit-2026-09-20-browser.json`, `audit-2026-09-20-forms-browser.json`, `audit-2026-09-20-route-crawl.json`, `audit-2026-09-20-workflow-proofs.json`, `audit-2026-09-20-form-proofs.json`, `audit-2026-09-20-recovery.json` and `audit-2026-09-20-load-smoke.json`. The mobile focus probe also printed its measured result in the audit tool output. Credentials and tokens are not included in this report.

One production regression run logged a closed response stream while a browser navigated away; all assertions completed successfully. It is retained in the log, but this audit did not establish it as a persistent application failure.
