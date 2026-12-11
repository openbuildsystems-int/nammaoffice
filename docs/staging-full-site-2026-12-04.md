# Complete staging site release — 4 December 2026

Deployed at https://staging.nammaoffice.com from the complete current workspace source. Release: `/srv/nammaoffice-releases/20261204-full-site`, replacing `/srv/nammaoffice-releases/20261204-explicit-rbac`. The earlier RBAC deployment omitted the newer public pages and menu; this release corrects that scope.

## Included

- SheRise at `/sherise`, iShoot at `/ishoot`, and Opportunities at `/opportunities`, including the desktop/mobile Explore menu, footer links and supporting assets.
- Candidate administration at `/admin/opportunities`, profile publication, search, filters, pagination and protected resume handling.
- The existing Proposal generator, Reimbursements, AI Review and explicit module access policy. Only super admins have implicit access. Admins and staff need explicit module grants, including Opportunities.
- The current workbook extraction correction for Balaji's UPS extras; existing staging location data and prices were not reimported or overwritten.

The full source snapshot contained 869 files, including 56 files differing from the prior staging source. No local environments, secrets, caches, generated demo artifacts or verification databases were packaged.

## Database and preservation

Migration `023-opportunities.sql` was applied after the previously applied `024-explicit-module-access.sql`. Its constraint permits Opportunities, Reimbursements and AI Review grants. Rehearsal and live migration fingerprinted 35 existing tables and confirmed that every account, explicit grant, session, business record and stored document remained unchanged. Repeating migration was a no-op.

Preserved six real accounts, three real proposals, nine proposal location records and 68 addons. The previous dummy-proposal cleanup remains intact. No candidate or resume seed ran on staging: the public directory shows the empty state until staff publish real profiles. No claims, proposals, LLM calls or outgoing test emails were created during live verification.

Backup: `/srv/nammaoffice-backups/20261204-before-full-site`, containing database/media archives, a second database dump at cutover, protected environment backup, previous image IDs, build logs and operations/evidence. The production container's image and start time were identical before and after this release.

## Verification

- Unit tests: 189 passed, four existing environment-dependent cases skipped. TypeScript, affected-file ESLint, local standalone build and Linux Docker build passed.
- Opportunities: 122 HTTP checks covering publication, PDF privacy, validation, permissions, search and pagination.
- Granular content access: 1,217 checks, including Opportunities and concurrent permission revocation.
- Reimbursement workflow: 319 checks. Explicit module RBAC: 147 checks, including private invoice access and queued mutation revocation.
- Local browser: 21 scenarios covering candidate create/publish/edit/unpublish, directory/search/downloads, admin navigation, module grants and responsive public pages/menu.
- Public staging browser: 31 scenarios at 320, 390, 768, 1024 and 1440 pixels. All three pages and each Explore destination passed; images loaded, the empty directory/search worked and there were no page errors or horizontal overflow. Desktop/mobile screenshots were inspected.
- Live accounts: 122 read-only permission checks for all six accounts, repeated through the public HTTPS hostname. Short-lived verification sessions were removed.

The first module-RBAC run correctly requested a reimbursement workflow fixture. Running its prerequisite supplied that fixture; the final run passed. The initial menu screenshots caught entrance animations, so settled screenshots were captured for visual inspection. These were verification setup issues, with no application change required.

Evidence and screenshots are in `.local/staging-full-site-2026-12-04/`. Reimbursement department/finance assignments and AI provider activation retain their prior configuration; this deployment did not invent assignments or provider credentials.
