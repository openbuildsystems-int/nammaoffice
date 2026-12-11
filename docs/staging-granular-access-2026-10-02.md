# Staging section access and dialogs — 2 October 2026

Deployed to https://staging.nammaoffice.com/admin/users.

Staff access is now independently configurable for Blogs, News, Case studies, Client logos, Testimonials, Hero promotions, Locations, Media library, Proposal generator and Enquiries. The Team page has grouped permission cards and an Edit access dialog. Navigation, dashboard cards, pages, stored records, revisions, publishing actions, media operations and status counts enforce the same grants. Access changes revoke existing sessions.

Application-triggered browser confirmations, alerts and text prompts have been replaced with styled accessible dialogs across content editing, media management, staff administration, rich-text link editing and the legacy admin components. Cancellation, error handling, pending states, duplicate submission, keyboard focus and mobile containment are covered. Native unload warnings have been replaced by immediate account-scoped draft recovery and existing autosave/navigation saving.

See [the access and dialog guide](./granular-access-and-dialogs.md) for section semantics, media permissions and draft recovery behavior.

## Verification

- Production builds, TypeScript and focused ESLint passed.
- 53 unit tests passed; four existing legacy Redis tests remain skipped.
- 953 new granular HTTP checks passed, including all content grant combinations, stored-kind spoofing, lifecycle actions, revisions, media separation, scoped counts and concurrent revocation during a queued save.
- Existing CMS HTTP (123), cross-page/API access (119), and proposal/RBAC (111) checks passed: 1,306 API checks in total.
- 38 browser scenarios passed, including nine new permission/dialog cases, existing publishing/cropping/proposals, login feedback, account switching, draft recovery and layouts through 200% reflow. No native browser dialogs occurred.
- Live staging verification passed 31 checks: allowed/denied sections, media separation, permission editing, no-op cancellation, once-only updates, session revocation, re-login, link validation and preservation of ten sample proposals. The live harness was corrected to wait for login-page hydration before filling fields after a forced session-expiry redirect.
- The migration check compared all ten existing accounts: roles, disabled states and effective access were preserved; one legacy content grant expanded to explicit sections.
- Deployed source hashes matched the checked application files.
- Temporary staging verification accounts were disabled and their sessions revoked after checks. Credential files were removed. No invitations or test emails were sent.

Artifacts: `.local/granular-access/`, `.local/granular-dialogs/`, and `.local/granular-access-verification.json`. The first local browser run had a test-only alert selector matching Next's route announcer; the corrected 38-case run passed. Settled/fresh-browser captures were used for final visual inspection to avoid screenshot artifacts during entry animation and viewport resizing.

## Deployment

Release: `/srv/nammaoffice-releases/20261002-granular-rbac-dialogs`.

Previous release: `/srv/nammaoffice-releases/20261002-admin-ui-consistency`.

Backups: `/srv/nammaoffice-backups/20261002-before-granular-rbac`, including database dumps, private environment backup, access snapshot and previous image IDs. Images are tagged `nammaoffice-web:before-granular-rbac-20261002` and `nammaoffice-worker:before-granular-rbac-20261002`.

Migration 012 is required. The previous application expects the retired `content` grant, so previous images alone are not a complete permissions rollback. Review the migration guidance before a rollback, especially if staff access has changed since deployment.
