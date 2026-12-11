# Reimbursement module — staging release

Deployed to `https://staging.nammaoffice.com/admin/reimbursements` on 16 October 2026.

- Release: `/srv/nammaoffice-releases/20261016-reimbursements`.
- Previous release: `/srv/nammaoffice-releases/20261016-password-usability`.
- Backups: `/srv/nammaoffice-backups/20261016-before-reimbursements/database.dump` and `media.tar.gz`. Previous web/worker image IDs and rollback scripts are retained in that directory.
- Migration: `018-reimbursements.sql`, applied through `migrateStudio()` only. No bootstrap, account provisioning, seed routines or historical notifications were run.
- The web service is healthy and the worker processes both proposal and reimbursement notifications. Public health, authentication gates and reimbursement login return links passed.

See [Reimbursement workflow](reimbursement-workflow.md) for configuration, permissions, workflow and operating rules. Administrators must add departments, assign their department and second reviewers, and select the shared finance team. No real assignments were guessed. Five active staging accounts were verified to have default access. No real claims, invoices, payment receipts or notification jobs were created during deployment checks.

Validation completed:

- Production Next.js build, TypeScript checks and ESLint for all changed application and test files.
- 139 unit tests passed; four existing environment-dependent tests skipped.
- 125 HTTP checks for submission, rejection/resubmission, independent approvals, exact amounts, duplicate invoices, idempotency, concurrent actions, private documents, invalid uploads, receipts, access revocation and routing changes.
- 21 notification checks covering concurrent workers, leases, local delivery, stale recipients/stages, retry windows, transport changes, failures and recovery.
- 65 authentication/session regression checks.
- Full reimbursement browser journey, including administrator configuration, editing, comments, rejection, resubmission, both approvals and finance receipt retrieval; desktop and mobile screenshots inspected.
- 16 existing browser navigation/password regression tests passed.
- Seven public staging checks and read-only module/access checks for all five active accounts passed.

Before/after hashes matched exactly for all 17 pre-existing business/authentication tables, including users, credential records, proposal versions, files, comments and settings. Earlier proposal, amenities and password fixes remain in this release. Staging alone was changed; production was not deployed.

Verification evidence, source hashes and screenshots are under `.local/reimbursements/`. The isolated local verification database and media were removed, the prior verification configuration was restored, and local PostgreSQL was returned to its original stopped state.

Rollback switches the application to the previous images and release. The additive reimbursement schema can remain in place; do not drop it or restore an older database over new reimbursement records merely to roll back application code.
