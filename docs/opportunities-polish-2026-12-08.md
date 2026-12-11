# Opportunities layout and account flow — 8 December 2026

## Changes

- Jobs and talent now use the same 1200-pixel outer container, desktop/mobile gutters and navigation position. Both directory tabs have equal widths and stay on one row at 320 pixels.
- Both filters share one scoped stylesheet. Inputs, selects and action buttons are 48 pixels tall, their columns line up across pages, and the controls use a subtle one-pixel border. The search icon has separate space from the text. Profile and account controls also use consistent heights and lighter borders.
- Sign-in offers **Job seeker** and **Employer / recruiter**. Job seekers land in their private profile; employers land in their hiring workspace. Signup, verification and password recovery preserve the intended destination. Specific job applications and company invitations retain their destination.

## Account and application behaviour

The public portal uses one Opportunities account with separate permissions for personal and company data. A person can intentionally use both workspaces. Choosing Employer on the login screen does not create a company membership or grant access to another company. Staff sign-in remains a separate authentication realm.

1. A job seeker signs in and saves their details and PDF resume in **My profile**. They can replace the saved resume whenever needed.
2. **I'm interested** opens the selected job's application screen. A signed-in person continues without signing in again. The screen uses the latest saved profile and resume, with a link to update them before submitting.
3. The applicant reviews the saved details, confirms sharing them and submits. This explicit step prevents a browsing or prefetched link from sharing a resume. Incomplete profiles return to profile setup; closed jobs cannot receive submissions; duplicate submissions are not created.
4. The job's company owner and active hiring-team members see the submission under **Hiring workspace → Job postings → Applicants**. They can read the submitted contact details and download the submitted PDF. Authorised Opportunities staff can review it through the admin portal.
5. Each application keeps its submitted details and resume. Later profile changes affect future applications. Applicants can access their own history; unrelated users and companies cannot access those submissions or resumes.

The public **Browse talent** directory remains a separately curated directory. Saving a private job-seeker profile does not publish it there.

## Verification

- Production build and focused ESLint passed.
- 14 unit tests and 178 backend workflow/security checks passed.
- All nine browser tests passed, including signup, company approval and recruiter posting, password recovery, resume uploads, application submission, recruiter access, per-job applicant filtering and mobile layout.
- A new browser journey uploads two different PDFs, applies to two different jobs, checks that the posting company receives the correct PDF for each, confirms that the first application retains its original PDF, and verifies that unrelated users cannot read the applications or resumes.
- Directory geometry is checked after switching Jobs → Talent → Jobs at 320, 390, 768, 1024, 1440 and 1920 pixels. Content gutters, tab widths, filter columns, control heights and horizontal overflow are checked. Representative screenshots were visually reviewed.
- All write tests ran against a dedicated local verification database with local mail delivery. Staging verification used existing records without editing profiles, jobs or applications; test sessions were signed out afterwards.
- The final mobile heading spacing correction passed an additional layout test across all six widths.

## Deployment

Deployed and verified at https://staging.nammaoffice.com/opportunities on 8 December 2026.

- Active release: `/srv/nammaoffice-releases/20261208-opportunities-polish-v2`.
- Original pre-change rollback backup: `/srv/nammaoffice-backups/20261208-before-opportunities-polish` and image `nammaoffice-web:before-opportunities-polish-20261208`.
- Final spacing correction backup: `/srv/nammaoffice-backups/20261208-before-opportunities-polish-v2`.
- All 923 source files matched the release manifest. No database migration, dependency update or staging demo-data reseed was performed.
- Six live browser check groups passed: aligned directories at six widths, public navigation, company-first job details, seeker sign-in/profile/history, recruiter postings/applicants/resume access, and staff sign-in/analytics. Existing demo seeker, recruiter and admin credentials were accepted. Twenty-one screenshots were captured, and representative final screenshots were visually reviewed.
- Direct access checks denied a seeker company-wide applicant access, denied unrelated application/resume access, denied a recruiter access to the applicant's private profile-resume URL, and denied a portal account staff API access. Submitted resumes remained available through the authorised application's download route.
- Completed HTTPS responses, database health and worker heartbeat passed. Production and the background worker retained their original images and start times. The deployment evidence records any React response-cancellation messages separately from unexpected errors; browser checks reported no page errors.
- Final deployment evidence: `.local/staging-opportunities-polish-v2-2026-12-08/deployment-result.json` and the corresponding live verification and screenshot files.

Local verification evidence: `.local/opportunities-polish-2026-12-08/verification.json` and `.local/opportunities-polish-2026-12-08/site/.local/opportunities-polish-evidence/`.
