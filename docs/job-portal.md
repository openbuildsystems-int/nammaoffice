# Opportunities job portal

Public jobs live at `/opportunities`. Applicants use `/portal/login`; NammaOffice admins and approved individuals use `/admin/login` to post. A public signup never creates a staff account, even if it uses the same email address as a staff member.

## Access and responsibilities

| Person | Access |
| --- | --- |
| Visitor | Browse published opportunities; sign up to apply |
| Applicant | Maintain a private profile and resume, apply and track their own submissions |
| NammaOffice administrator with Opportunities access | Post opportunities, manage companies and oversee all applicants |
| Individual explicitly granted the Opportunities module | Post opportunities and review applicants for their own postings |
| Existing public-account poster | Review applicants for their existing postings; new posting, editing and closing require an approved posting account |
| Super admin | Invite approved individuals and grant or revoke the Opportunities module through Users / Edit access |

Public signup never grants posting access, regardless of submitted role, company name, email domain or an approved company membership. Approved individuals use the existing staff sign-in and receive only the modules explicitly granted to them. Module revocation and account suspension are rechecked on the server before posting or reading applicant details.

## Job-seeker journey

1. Open a job and choose **I'm interested**.
2. Sign in, or create an account and verify the email link. The chosen job is retained through signup and login.
3. Complete the private profile: name, phone, city, professional title and a PDF resume. Add experience, education, skills, availability and portfolio links as needed.
4. Review the details and resume being shared. Explicitly consent to sharing them with the original opportunity poster and authorised NammaOffice administrators.
5. Submit once. The application appears in **My applications**, and the original poster receives an email linking to the authenticated review screen.
6. Track the hiring stage and messages. An active application may be withdrawn, but the same account cannot apply twice to the same posting.

Resumes accept validated PDFs up to 5 MB and 30 pages. They are private and served only through authenticated, permission-checked downloads. The former Browse talent menu is hidden from public navigation. The legacy curated directory at `/opportunities/talent`, its profile pages and PDF downloads require a staff session with the Opportunities module. They are excluded from the sitemap and marked noindex. Self-service profiles are private and are never published there.

Each application stores the submitted profile, verified email, phone, resume version, job description, company name and consent version. Later changes to a profile, resume or JD do not rewrite earlier applications. A stale application screen must be refreshed if its profile or published JD changed before submission. Repeated or simultaneous submit requests return the existing application.

## Posting and applicant review

1. Open **Post a job** on Opportunities. This opens the authorised posting workspace at `/admin/opportunities`, through staff sign-in when needed.
2. A NammaOffice administrator or individual granted **Opportunities** chooses **Post a job**, selects an approved company, writes the role and publishes. They can post multiple opportunities without a posting-count limit. The company details describe the employer; company membership is not a posting permission.
3. Administrators add and approve company details. Approved individuals can prepare private drafts while a company is awaiting review. Public accounts cannot create self-service company workspaces or invite new publishers.
4. Each posting has an **Applicants** button for its original poster and authorised administrators. It opens just that posting’s submissions, including the saved professional details, contact details and submitted resume.
5. Only the poster and authorised administrators can review those applicants or change hiring stages. Other approved individuals cannot read another poster’s applicants, even when they work with the same company.
6. Applications retain the submitted profile, resume and job description. Later edits affect future applications. Applicants can view their own history and withdraw active submissions.

The public signup and sign-in forms are a single applicant flow, with no employer/recruiter role choice. Ordinary applicants see profile, applications and account navigation. Existing public-account posters retain a **My past postings** view for historical applicants, with no posting, editing or closing controls. No existing company, posting or application is deleted or reassigned.

To approve an individual, a super admin invites their staff account and enables **Opportunities** in **Users → Edit access**. Existing administrator/module rules remain in effect; granting Opportunities does not grant other admin modules or company/account approval powers.

New applicant notifications go to the original poster; the worker rechecks queued notifications at delivery. New submissions record sharing consent version `application-sharing-v2-poster`. Browse talent remains hidden publicly and protected for staff with Opportunities access, including direct profile and PDF URLs.

## Analytics

- All-time counts: accounts, verified emails, job-seeker profiles, hiring-team members, companies, pending reviews, open jobs and submitted applications.
- Period counts (7, 30, 90 or 365 days): new accounts, successful sign-in events, distinct people signing in, distinct applicants and applications submitted.
- Conversion: distinct job seekers who both signed in and applied during the period, divided by distinct job seekers who signed in during that period. Hiring-only accounts are excluded. This is a period intersection, not page-view tracking or a claim about visitors who never authenticated.
- Application stages and daily activity use India time. Withdrawn/rejected records remain in submission totals. A person with both capabilities appears in each relevant capability total, while distinct-person metrics deduplicate that account.
- Failed notification delivery is surfaced in Analytics. Notifications use the existing mail provider and a durable outbox with retries, expiry, recipient permission checks and provider idempotency keys. Emails contain authenticated links, not attached resumes or candidate contact details.

## Deployment and verification

Migration `025-job-portal.sql` adds a separate public authentication realm, profiles, companies/memberships/invitations, jobs, application snapshots, audit events and a mail outbox. It does not modify existing staff accounts, grants, proposals, reimbursements, locations or curated talent records. Both web and worker must be updated together. Public email verification and password recovery require the existing mail provider to be configured.

Run the API suite with `scripts/studio/test-job-portal.ts` and browser suite `tests/browser/job-portal.spec.ts` only against an isolated local verification database with local mail delivery. The suites intentionally create fictional accounts/jobs and exercise suspensions, permission changes, resumes and hiring decisions. Never seed these fixtures in staging or production.

The release procedure backs up staging, rehearses the migration on a restored copy, fingerprints existing business records before and after migration, builds web and worker from the same source snapshot, verifies module permissions and checks the live pages. An application rollback can use the previous web/worker images while leaving the additive portal tables intact; dropping those tables would destroy any new portal submissions.

## Branded staging demo (7 December 2026)

The portal reuses the original NammaOffice logo, Satoshi/Inter typography and the public site's black, cream and brick-red colours. Staff login, the admin shell and portal email headers use the same logo. Staff email templates retain their image-free presentation with the brand palette. Mobile navigation and links retain touch-sized targets.

The explicitly requested demo seed contains 18 accounts (2 Opportunities-only staff, 16 public accounts), 6 fictional companies, 30 jobs (24 open, 4 drafts, 1 closed, 1 expired), 7 private sample resumes and 36 applications across all eight stages. One public account is both a company owner and a job seeker. Separate blank-profile and invitation accounts support onboarding. Historical demo activity is labelled in the database and included in staging analytics.

- Under the current posting policy, seeded public owners and recruiters retain access only to applicants for their own historical postings. New posting requires an explicitly approved Opportunities account. An Opportunities admin reviews companies; an Opportunities editor cannot approve companies or suspend people.
- Every seeded company has `is_demo=true`; demo jobs are visibly marked and are noindex. Demo accounts can apply only to demo jobs and manage only demo companies. Normal accounts cannot apply to demo jobs. Invitations cannot cross the demo/live boundary.
- Notifications to reserved `@demo.nammaoffice.test` addresses, or for demo companies, are captured in `portal_mail.is_demo`. The worker excludes them from outbound delivery and delivery-failure metrics. A recipient can read only their own messages through the authenticated Demo inbox. Regular mail delivery is unchanged. The common staff mail transport also captures reserved demo-address mail locally.
- Demo staff have only the Opportunities module. Existing super admins and real staff credentials are unchanged. Reserved demo staff identities cannot sign in on production.
- Passwords and resume bytes are supplied from a private JSON file; they are never committed, added to public assets or packaged into deployment source. Provisioned demo emails are verified; public signup still requires normal email verification.

Run `node --import tsx scripts/studio/seed-portal-demo.ts --input /private/demo-input.json --allow-staging` only with the staging configuration. Local use requires a `nammaoffice_verify_*` database. Production is rejected. The seed is atomic and additive; registry `portal-demo-20261207-v1` makes repeats preserve passwords, records and test progress. Existing accounts with colliding demo emails cause a refusal rather than an overwrite. Re-running is not a reset operation.

`test-portal-demo.ts --input /private/demo-input.json --read-only` verifies all passwords, session boundaries, sample files and read permissions. Without `--read-only`, it exercises mutations only on an isolated local verification database. The normal portal integration and browser suites continue to cover non-demo signup, email verification, recovery, concurrency and recruitment flows.
