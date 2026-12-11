# Proposal addons and reimbursement flow — staging release, 21 October 2026

The tested proposal catalogue/addon UI and configurable reimbursement approval flow are deployed at https://staging.nammaoffice.com. This is a staging release.

- Release: `/srv/nammaoffice-releases/20261021-workflows`.
- Previous release: `/srv/nammaoffice-releases/20261016-openrouter`.
- Backup: `/srv/nammaoffice-backups/20261021-before-workflows`.
- Migrations: `021-proposal-addons.sql` and `022-reimbursement-levels.sql`; all 22 migrations are applied.
- 833 source files were verified against the workspace manifest; 43 files changed from the previous deployed release.

## Repeated verification

Two complete runs used separate, newly created local databases, fictional staff accounts, local email delivery and the production standalone build. Each run passed:

| Check | Passed per run |
| --- | ---: |
| Node unit tests | 185 |
| Python calculation/PDF tests | 75 |
| Proposal HTTP/access checks | 115 |
| Proposal approval, discussion, version and authorization checks | 264 |
| Proposal notification/retry checks | 161 |
| Reimbursement workflow, permission, document and payment checks | 319 |
| Reimbursement notification/recovery checks | 27 |
| Proposal location-directory and PDF checks | 41 |
| Browser scenarios | 41 |

Four unrelated external-service unit tests were skipped in each unit run. TypeScript, affected-file ESLint, whitespace checks, the local production build and the staging Docker build passed.

Browser scenarios exercised both legacy and chart-based reimbursement routes, rejection/resubmission, editing restrictions, independent approvals, the finance receipt upload/download, and mobile settings. Proposal coverage included shared amenities, addon selection/removal tags, catalogue/location/proposal price inheritance, zero and missing prices, stale requests, GST and discounts, immutable cloning, access controls, approval and PDF download. Layout checks included 320, 390, 768 and 1440 pixel viewports where applicable; representative mobile screenshots were visually reviewed.

The fresh-database run exposed a test dependency: the catalogue filtering test expected twelve pre-existing addons. The test now creates and cleans up its own twelve services. Both full runs then passed. No application change was required by this verification pass.

The actual Linux web image also rendered the same fictional addon proposal twice, with matching extracted text, correct GST/addon totals and no seat-allocation section. These renders used no database or network connection.

## Migration and staging checks

The database and media were backed up and their archive contents verified. Previous web/worker images and the environment file were retained privately. The upgrade was first rehearsed on a temporary database restored from staging. All existing rows/columns across 37 public tables matched before/after fingerprints; repeating the migration made no further changes. The rehearsal database was removed.

At cutover, web and worker were stopped briefly and a second database/media backup captured the stopped state. Only `migrateStudio` ran; CMS setup, account bootstrap and demo seeds were not run. The same 37-table preservation assertions passed during the real migration. All 13 proposals, 20 versions and 40 proposal files were preserved. Existing department configuration remained unchanged; five inactive chart departments were added.

After activation:

- Both module bootstrap/list handlers passed read checks for all five active staging staff accounts.
- Administrator reimbursement settings loaded the configured approval-level and head labels.
- The web container was healthy and the worker heartbeat was current.
- Eighteen public HTTP checks passed, including private API access, login redirects, document return links, homepage, password visibility control and health endpoint. The public checks were repeated.
- Runtime logs contained no errors during the post-deployment check.
- No real reimbursement, quotation, outgoing test email or AI request was created by staging verification.

The existing login destination allowlist preserves document links and removes view/filter parameters. The public smoke check follows that contract.

## Business configuration still needed

The chart labels are present for Infra, Operations - Kongu, Operations - Delta, Sales and Common Reimbursement. Those departments remain inactive until an administrator assigns the confirmed staff accounts and finance users. The PDF does not identify login emails, the Operations L2 approver or finance staff. Labels alone do not grant review permissions. The previous inactive “Infra Team” department was preserved.

After the release, the user authorized importing the requirements workbook into staging. The seven workbook locations, 21 shared amenity categories and 68 premium addons are now imported using confirmed published addresses where available. PLA Complex, Trichy remains unchanged. SS Tower is saved inactive pending its city/address, and unconfirmed prices remain blank. See [the matrix import record](staging-matrix-import-2026-10-21.md) for mappings and verification. The local demonstration seed was not used on staging.

## Evidence and recovery

Local evidence is in `.local/staging-workflows-2026-10-21/`, including both test runs, browser screenshots, migration fingerprints, container PDF, source manifest, build/deployment logs and live checks. The initial fixture failure is preserved separately. The original local demo and `.local/verification.json` were restored and its health endpoint passed.

Server deployment/recovery scripts are retained in the backup's `operations/` directory. The rollback script refuses to start the older application once addon proposal snapshots or routes beyond the legacy two-level reimbursement flow exist. In that situation, keep compatible web/worker code and repair forward; restoring an older database would discard subsequent work. No rollback was needed.
