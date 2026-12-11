# Administrator self-approval — 4 October 2026

Release `20261004-admin-self-approval` is deployed at https://staging.nammaoffice.com. It restores the requested ability for admins and super admins to explicitly approve proposals they create or regenerate, without requiring another proposal head. This supersedes the universal independent-review restriction described in earlier release reports.

## Resulting behavior

- Admins and super admins can generate a draft, review it, click Approve, and download the approved PDF. This also works with no configured proposal heads.
- Regenerating creates a new pending version. The administrator must explicitly approve that version before its final PDF becomes available; the previous version's approval does not carry forward.
- An admin or super admin may also approve a proposal originally created by an employee when that administrator generated its current version.
- Employee creators/generators cannot approve or reject their own work, even when assigned as module heads. They still require an independent eligible head.
- An unrelated administrator still needs a proposal-head assignment to decide someone else's proposal. Generating an older, superseded version does not confer decision rights on the current version.
- Disabled, unactivated, demoted, removed or otherwise ineligible accounts do not retain the self-review exception. Existing version, archive, access and concurrent-decision controls remain enforced.

The API, reviewer lists, generation checks, decision checks, email enqueue and queued-delivery checks use one shared reviewer policy. Additional notification addresses receive copies and gain no approval access. Administrator self-notifications are deduplicated when the same address is also a configured head or notification copy. Roles and eligibility are checked again before queued messages are sent.

The UI uses the server's decision permission rather than unconditionally hiding actions from authors. Administrator buttons read **Generate draft** and **Regenerate draft**, with guidance explaining the explicit approval step. The sidebar lists eligible reviewers. Module settings allow an empty assigned-head list and explain that employees need an assigned reviewer.

## Completed verification

| Check | Result |
| --- | --- |
| Next.js production build and staging Docker images | Passed |
| Full ESLint, TypeScript and whitespace checks | Passed |
| Reviewer policy, mail, permission and Resend unit tests | 21 passed |
| Base proposal and three-role RBAC HTTP checks | 115 passed |
| Expanded approval workflow HTTP checks | 264 passed |
| Durable notification checks in a private test schema | 161 passed |
| Browser approval/access scenarios | 11 passed |
| Live health, homepage and login | HTTP 200 |

HTTP and browser coverage includes both administrator roles, sole/zero-head configurations, explicit approval and rejection, required rejection notes, approval comments and decision attribution, real PDFs, regeneration and renewed approval, stale/repeated/archived decisions, employee self-review denial, and concurrent permission revocation. Notification tests cover eligibility changes and duplicate-recipient handling.

The browser run initially passed ten scenarios and timed out in one newly added test whose checked-checkbox locator shrank during iteration. That test was corrected to use a stable checkbox list; its targeted recheck passed. No application change was required for that test failure. Screenshots for both administrator roles and the employee error state were visually reviewed.

All mutating tests used an isolated local database and captured/local email. Test resources were removed afterward. No live test accounts, proposals, decisions or messages were created.

## Live confirmation and preservation

A read-only server check evaluated Praveen's actual account against the deployed proposal handlers. Before deployment, all five of Praveen's pending proposals reported `can_decide: false`. After deployment, all five report `can_decide: true`, include Praveen among eligible reviewers, and remain pending. The generation reviewer check also includes Praveen without requiring another head. None of those proposals was regenerated or approved by this verification.

Both accounts present before this deployment were retained, including the team account added after the earlier reset. Fingerprints across 17 data tables are identical immediately before and after deployment, including authentication accounts, proposals, PDF bytes, media, CMS content, comments, history and module settings. At verification time, staging contains 12 proposals, 16 versions and 32 stored PDF files. This update runs no migration or seeding step.

Database and media backups plus prior image references are retained at `/srv/nammaoffice-backups/20261004-before-admin-self-approval`. Resend remains configured and the worker heartbeat is current. Existing user-generated notification history was preserved; this release does not claim an additional live inbox-delivery test.

Refresh the open staging admin page to load the updated controls. Then regenerate the proposal, review its current version, and select Approve.

Private execution evidence is retained in `.local/admin-self-approval/`.
