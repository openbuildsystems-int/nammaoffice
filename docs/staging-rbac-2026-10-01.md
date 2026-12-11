# Staging release: RBAC and proposal generator

Deployed 1 October 2026 to `https://staging.nammaoffice.com` on the dedicated staging VPS. Source release: `/srv/nammaoffice-releases/20261001-rbac-proposals`, linked from `/srv/nammaoffice`. Runtime environment remains `/etc/nammaoffice/cms.env`.

The release was packaged from the current workspace with an explicit source-file allowlist. Private environments, local databases, credentials, dependency directories and browser artifacts were excluded. The archive SHA-256 is `f84f56693a15bbffed6ffb20c3db4386aa21bf65b68d0fb9ce915f375fa0b377`, verified after upload. No Git push or production release was performed.

## Migration and recovery

Migrations 009–011 implement the role upgrade and proposal storage/defaults. The earliest active admin becomes Super admin; existing members retain Website content. Other grants start empty. Existing sessions are invalidated, so staff must sign in again.

Before deployment, the previous source, runtime configuration and database were saved under `/srv/nammaoffice-backups/20261001-before-rbac` with restricted permissions. `rollback.dump` was taken after stopping the old web and worker processes, immediately before migration. Persistent media remains in `nammaoffice_media`; PostgreSQL remains in its existing named volume.

Previous code is retained at `/srv/nammaoffice-releases/20261001-before-rbac`. Previous image tags are `nammaoffice-web:before-rbac-20261001` and `nammaoffice-worker:before-rbac-20261001`.

A rollback needs both the old code and the matching database checkpoint: the old access layer does not recognize Super admin. Stop web/worker before restoring. Restoring the checkpoint discards changes made since that checkpoint, so take a fresh backup and assess any new data before using it. Do not delete Docker volumes.

## Validation

- TypeScript and production builds passed locally and in the staging Linux image.
- ESLint: no errors; one pre-existing unused `actor` warning in EntryManager.
- npm dependency audit: zero reported vulnerabilities after updating Next.js to 16.3.8.
- Unit tests: 48 passed; 4 optional legacy Redis tests skipped.
- Original proposal rendering/calculation tests: 42 passed.
- CMS HTTP: 123; staff mail: 80; Google policy fixtures: 11; location/SEO: 42; public forms: 34; page/API access: 119; proposal/RBAC: 111 checks passed.
- Browser regression suite: 31 scenarios passed, including real generation, approval, download and admin-controlled grant/revocation.
- Local PDFs were inspected for five pages, the correct monthly total and DRAFT watermarks on every preview page.

Live staging verification passed 32 checks, including generation in the deployed Linux container, approval, private download, staff isolation, escalation prevention and grant/revocation. The deployed draft and clean PDF each have five pages, the correct ₹95,000 monthly total and the expected watermark state. A separate live browser check verified the generator, team module controls, phone layout and absence of JavaScript errors. Synthetic accounts and documents used for deployment checks are clearly marked; accounts are disabled after verification, their sessions revoked, and their proposals archived. No invitation or proposal email is sent by deployment verification. The existing staging mail and public-form configuration is preserved.
