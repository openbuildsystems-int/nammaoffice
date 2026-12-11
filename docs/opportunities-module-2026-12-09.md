# Opportunities: approved posting access

Deployed to https://staging.nammaoffice.com/opportunities on 9 December 2026. This supersedes the company-member posting policy in the earlier same-day release. Production was not changed.

## Current behavior

- NammaOffice administrators with Opportunities access and individuals explicitly granted that module can post multiple opportunities through `/admin/opportunities`.
- A super admin grants approved individuals access through **Users → Edit access → Opportunities**. Public signup, email domains and company memberships do not grant posting access.
- Public signup is one applicant flow: verify email, complete the private profile, upload a PDF resume, apply and track submissions. The employer/recruiter choice has been removed.
- Approved individuals get direct **Post a job** and per-posting **Applicants** actions. Company approval and account administration remain administrator responsibilities.
- Only the original poster and authorised administrators can review an application's details and submitted resume. Applicants retain access to their own submissions. Revoked grants and disabled accounts are checked again on the server.
- Historical public-account posters retain their earlier applicants in **My past postings**. Public accounts cannot create, edit or close postings, create company workspaces or invite publishers.
- Browse talent remains hidden publicly; direct curated profile and resume access still requires the Opportunities staff permission.

## Validation

- Production build, TypeScript and scoped ESLint passed.
- 15 unit checks, 136 portal integration checks and 190 existing-demo checks passed against an isolated local database with local mail.
- All 9 browser tests passed, covering signup, verification, profile and resume upload, application submission, direct approved posting, scoped applicant review, recovery and responsive layouts.
- All 7 live staging verification groups passed, including six screen widths, 24 protected curated profiles and resumes, public-account restrictions, approved posting forms and original-poster privacy. Staging checks made no business-data changes.
- Fingerprints of profiles, companies, jobs, applications, resumes, content, accounts, company memberships and staff grants matched before and after deployment. Web and worker health passed; production's image and start time were unchanged.
- One React streamed-response cancellation was logged during browser navigation (`The destination stream closed early.`). The framework's destination-close handler produces that message; all page/API assertions passed and there were no browser errors or other runtime errors. The cancellation remains recorded separately in deployment evidence.

## Release and recovery

Release: `/srv/nammaoffice-releases/20261209-opportunities-module`.

Previous release: `/srv/nammaoffice-releases/20261209-opportunities-private`.

Verified backup: `/srv/nammaoffice-backups/20261209-before-opportunities-module`, containing the database, media, environment, prior image IDs, build/runtime logs and deployment evidence. Previous web and worker images are tagged `before-opportunities-module-20261209` for rollback.

Both staging web and worker were built from the same verified 925-file source snapshot. Only 23 scoped files changed; unrelated working-tree changes were excluded. No database migration or staging seed ran, and no existing account was granted new permissions.

Local evidence, the exact scoped diff, source manifests and live screenshots are in `.local/opportunities-module-2026-12-09/`. Private test credentials remain outside source and deployment archives.
