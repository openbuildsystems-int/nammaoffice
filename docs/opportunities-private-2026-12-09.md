# Private opportunity applications — 9 December 2026

The public Opportunities page now has **Browse jobs**, **Post a job**, and **My profile**. The former Browse talent menu is removed. Legacy curated talent pages, their metadata and resume downloads require an active staff account with the Opportunities module. They remain available to staff without republishing or deleting existing records, and are excluded from the public sitemap. Demo jobs are also excluded from the sitemap, matching their existing noindex policy.

Approved company members can post any number of opportunities. New applicants sign up, verify their email, complete their private profile and upload a PDF resume before applying. Application snapshots preserve the details and resume submitted to each posting.

The original poster can view applicants, submitted contact details and resumes for that opportunity. Authorised NammaOffice administrators retain oversight. Other members or owners of the same company cannot access another poster’s applicant list, count, details, resume or hiring-stage actions. Ordinary staff likewise see only applicants for their own postings. Applicant access is removed when membership, company approval or the relevant staff grant is revoked. Applicants can still read their own application history.

New application alerts go to the original poster. The worker rechecks older queued alerts against that same rule before delivery. New applications record sharing consent version `application-sharing-v2-poster`.

## Verification

- TypeScript, focused ESLint, the production build and 17 unit tests passed.
- 209 portal checks passed, including posting multiple opportunities, signup verification, required profiles and PDFs, immutable submissions, cross-company and same-company isolation, staff oversight, revoked access and queued notification eligibility.
- 128 legacy talent checks passed, including anonymous and ungranted staff denial, authenticated publication views, PDF access, search and pagination.
- All 12 browser scenarios passed: applicant signup through submission, member company approval and recruiter posting, resume replacement and per-posting review, account recovery, public navigation, responsive layouts and authorised staff talent editing. The final navigation wording passed two additional focused checks across six screen widths.
- Test accounts and submissions were confined to a fresh local verification database with local mail delivery.

Local evidence: `.local/opportunities-private-2026-12-09/`. The existing unrelated working-tree edits were preserved; the task-specific source diff is retained there as `task.diff`.

## Staging release

Deployed to <https://staging.nammaoffice.com/opportunities> on 9 December 2026. Both the web container and notification worker use the new release. Production remains unchanged.

- Release: `/srv/nammaoffice-releases/20261209-opportunities-private`.
- Previous release: `/srv/nammaoffice-releases/20261208-talent-demo`.
- Verified database/media backup and previous web/worker image references: `/srv/nammaoffice-backups/20261209-before-opportunities-private`.
- All 925 release-source hashes were checked. No database migration or demo-data reseed was required.
- Seven live verification groups passed with existing demo accounts: public navigation at six screen widths, denial of all 24 legacy profile/resume URLs, private applicant workspace, original-poster applicant lists/downloads, same-company isolation, staff oversight and health/runtime checks.
- Database fingerprints for content, companies, jobs, applications, profiles and resumes match before and after verification. Existing records were preserved. Test sign-ins and downloads create their normal session/audit activity.
- Web health and worker heartbeat passed. No browser or runtime errors were observed. Verification sessions were signed out.
- Evidence: `.local/opportunities-private-2026-12-09/staging-verification.json`, `staging-screenshots/` and `deploy/`. A server-side copy is retained in the backup’s `operations/` folder.

To roll back, restore the previous release symlink and both images recorded as `web-image` and `worker-image` in the backup, then recreate only staging web and worker with `--no-deps --no-build`. Existing submissions do not require a database restore.
