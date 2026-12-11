# Browse talent samples — staging, 8 December 2026

Published 24 fictional candidate profiles with 24 downloadable sample PDF resumes at <https://staging.nammaoffice.com/opportunities/talent>, as requested by the client. The profile detail page's **Browse talent** link now returns to the talent directory.

The samples cover engineering, design, finance, marketing, human resources, data and analytics, customer success, operations, and sales. They span Coimbatore, Erode, Salem, Tirupur, and Trichy, with different experience levels, employment types, and work arrangements. The directory has two pages of 12 profiles each.

Every card is marked **Sample profile**. Profiles and PDFs state that they are fictional and are not available candidates. Sample profile pages are noindex and are excluded from the sitemap. No real personal contact details or private job-seeker resumes were published.

## Managing these profiles

Open `/admin/opportunities/talent` with the existing Opportunities module access. These are ordinary CMS records: they can be edited and published, or removed from public view using **Unpublish & archive**. All sample slugs start with `sample-`. Existing public-account and staff permissions remain in effect.

Curated Browse talent profiles are separate from private job-seeker accounts. Adding these samples does not create new login accounts or change existing application records.

## Import and verification

The import used the normal authenticated CMS creation, PDF-upload and publication APIs. It preserved the audit history and upload rate limits. Its registry records entry IDs, published revisions, resume IDs, and PDF hashes. Running it again created zero records and skipped all 24 published samples.

Verification completed:

- All 24 one-page PDFs rendered and visually reviewed; all profile payloads passed publication validation.
- Local import and duplicate prevention verified before staging publication.
- Local production build and focused ESLint passed.
- Five live browser verification groups passed: complete directory/pagination; search and combined filters; all profiles and PDF downloads; profile navigation and browser download; responsive layouts.
- Every public PDF matched its prepared SHA-256 hash. Attachment, no-store, noindex and content-type headers were checked.
- Both directory pages contain exactly the expected 24 names without duplicates. Search, city/category/work-arrangement filters, clearing filters and empty results work.
- Directory and profile layouts checked at 320, 390, 768 and 1440 pixels; eight full-page staging screenshots retained. No horizontal overflow or browser page errors.
- Six complete HTTPS responses checked, including Jobs, a job detail page and portal sign-in.
- Existing data fingerprints unchanged: 30 jobs, 7 companies, 36 applications, 17 portal users, 8 private profiles, and 50 other CMS entries.
- Staging health and worker heartbeat passed; no runtime errors or React response cancellations during final verification.

## Deployment and evidence

- Release: `/srv/nammaoffice-releases/20261208-talent-demo`
- Previous release: `/srv/nammaoffice-releases/20261208-opportunities-polish-v2`
- Web image: `sha256:d5d7e27bf7a5822ec93933e61776b09fd160e1e31fb6d9cf33c07194ef62f569`
- Rollback image: `nammaoffice-web:before-talent-demo-20261208`
- Verified database/media backup: `/srv/nammaoffice-backups/20261208-before-talent-demo`
- Local verification and deployment evidence: `.local/staging-talent-demo-2026-12-08/`
- Local sample data, resumes and import registry: `.local/talent-demo-staging-2026-12-08/`
- Server-side verification, import evidence and screenshots: the backup directory's `operations/` folder.

Only the staging web container was recreated. Production and the background worker retained their previous images and start times. No database migration or existing demo-data reseed was performed. All 923 release-source file hashes were verified.

The original `seed-opportunities-demo.ts --verification` script remains restricted to isolated local databases. Staging publication used a separate explicitly targeted one-time importer.

For a web rollback, restore the previous release symlink and tagged image using the recorded activation script's recovery procedure. Samples remain compatible with the previous release. To remove sample content, archive the entries listed in `import-staging.json`; a whole-database restore is unnecessary for that operation.
