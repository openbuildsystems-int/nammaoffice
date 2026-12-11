# Opportunities feedback - 7 December 2026

Source: today's direct WhatsApp conversation with Senthil Sennimalai. The six annotated screenshots were sent between 5:37 PM and 5:51 PM IST; the recruiter follow-up was sent at 5:54 PM. Only the requested product feedback was used. No WhatsApp reply was sent.

| Request | Implementation |
| --- | --- |
| Add an emotional Back to Roots introduction | The jobs page now opens with “Your next chapter. Closer to home.” and a message about building a career near the people and places that matter. |
| Remove the large registration and employer panels; use a compact My profile entry | Jobs, talent and job details share a compact public navigation bar with My profile on the right. It opens sign-in when the visitor is signed out and the profile editor when signed in. |
| Keep My applications under My profile | Removed My applications from the public directory tabs. The profile page has explicit links to My applications, Hiring workspace and Find a job. |
| Explain which profile fields are mandatory | A requirements summary and accessible field labels distinguish Required, Required to apply and Optional. A name is required to save; name, verified email, phone, professional title, city and a PDF resume are needed to apply. Incomplete profile drafts remain saveable. |
| Add a bottom section for future opportunities | A dedicated section links Submit your profile to the existing private profile setup. It explains that saving does not apply to a job or share a resume automatically. |
| Show the company first, followed by the role | The company description and website appear above the role and its requirements on desktop and mobile. The duplicate company card was removed from the lower sidebar. |
| Confirm recruiter access to postings and applicants | The existing company permissions and per-job Applicants action are retained. The end-to-end test now covers a recruiter publishing a role, receiving a submission, reading the submitted contact details and downloading its resume, then switching to another job with no applicants. |

## Related navigation correction

When signup begins through the general My profile entrance, choosing Hire people now opens the hiring workspace after verification and sign-in. Specific job applications and invitation destinations still take precedence and keep their original return path.

## Scope

The future-opportunities action saves a private profile in the existing system. It does not enroll a person into a public talent directory, grant employers access to their resume or promise automatic matching or notification. The screen makes this distinction explicit.

Deployed to https://staging.nammaoffice.com/opportunities on 7 December 2026. Production is unchanged.

## Verification

- Production build and focused ESLint checks passed.
- 13 unit tests and 178 backend workflow checks passed.
- All 7 browser tests passed, covering signup, profile drafts, applying, company review, recruiter posting and applicant access, account recovery and the requested navigation changes. The company journey expectation was updated to match the setup form now opened directly after employer signup.
- Desktop and phone layouts were checked at 1440, 390 and 320 pixels; representative screenshots were visually reviewed.
- Local preview: http://127.0.0.1:3022/opportunities. The previously supplied demo accounts are available here too. Staff use /admin/login; public users use /portal/login.
- Staging verification passed for public navigation, company-first job details, job-seeker sign-in and profile guidance, recruiter applicant/contact/resume access, and staff sign-in and analytics. The changed pages fit 1440, 390 and 320 pixel viewports; 15 live screenshots were captured and representative desktop/mobile screenshots were visually reviewed. No browser page errors were reported.
- Live checks used existing demo accounts and records. No profiles, postings or applications were edited or created; all three verification sessions were signed out afterwards. The existing demo dataset was preserved.
- No message was sent to Senthil.

## Deployment record

- Active staging release: `/srv/nammaoffice-releases/20261207-senthil-feedback`.
- Previous release: `/srv/nammaoffice-releases/20261207-portal-demo`.
- Rollback backup: `/srv/nammaoffice-backups/20261207-before-senthil-feedback`, containing verified database/media archives, environment, previous image reference, operations and verification results.
- Rollback web image: `nammaoffice-web:before-senthil-feedback-20261207`.
- All 921 release source hashes were verified. The delta contains eight runtime files and two browser test files.
- Only the staging web container was replaced. No dependency changes or database migrations were needed. The production and worker image IDs and start times are unchanged.
- The HTTPS health check, database connection and worker heartbeat passed after deployment; no runtime errors appeared in the new web container log.
- Local deployment evidence: `.local/staging-senthil-feedback-2026-12-07/deployment-result.json`. Live browser checks and screenshots are in the same directory.
