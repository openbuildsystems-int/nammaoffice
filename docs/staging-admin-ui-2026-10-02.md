# Admin UI consistency — 2 October 2026

Deployed to https://staging.nammaoffice.com/admin/users.

The Team & access page now separates each member's role, module permissions and account actions. Module labels no longer collide with checkboxes. Role selectors use the shared form controls. Search, status filters, loading, retry and empty states support the directory; smaller screens use member cards. Self-disable and last-super-admin protections are visible in the UI, with existing server authorization retained.

Shared admin styles now distinguish text fields, selects, checkboxes, radios, ranges and uploads. Typography, spacing, borders, buttons, status badges and focus states follow the same scale. Forms use at least 16px text and 44px controls on small screens. Proposal forms, settings, dialogs and amenity menus share these conventions. Long names, narrow columns, tables, pagination and dialogs remain contained.

The current navigation item stays visible when opening a page and when changing viewport size. Account sign-out clears the previous account's in-memory navigation and data caches. The activity log now announces loading, offers retry after failure and explains an empty result.

## Verification

- Production builds, TypeScript and focused ESLint passed.
- 51 unit tests passed; four existing legacy Redis tests remain skipped.
- Nine layout/browser regressions passed, including checkbox geometry and keyboard focus, dialog focus return, activity recovery, long names, and navigation visibility after resizing.
- Ten existing workflow browser scenarios passed, including role changes, session revocation, proposal access grants, generation, approval, PDF download and privacy across account switching.
- An independent audit covered 18 admin routes at four viewport sizes: 72 combinations, with no browser exceptions or document/main overflow. Team-specific checks also covered 320px width. The 720×450 layout viewport represents reflow at 200% zoom in a 1440×900 browser.
- 44 live staging checks passed at 1440, 768, 390 and 320px. Ten existing sample proposals remain present. No browser exceptions occurred.
- One live Chrome sign-in took 831ms from click to overview heading. This is an observed run, not a latency guarantee.
- Deployed source hashes matched all 21 checked admin source files.
- Temporary staging verification account disabled, sessions revoked, and credential/session files removed. No invitations or test emails were sent during live verification.

Local evidence is retained under `.local/admin-consistency/`, with screenshots in that folder and `.local/team-ui/`, `.local/proposal-ui/`, and `.local/admin-ui-audit-final/`.

## Deployment and rollback

Current release: `/srv/nammaoffice-releases/20261002-admin-ui-consistency`.

Previous release: `/srv/nammaoffice-releases/20261001-proposal-ux-performance`.

Backup directory: `/srv/nammaoffice-backups/20261002-before-admin-ui`, including database dumps, private environment backup and previous image IDs. Previous images are tagged `nammaoffice-web:before-admin-ui-20261002` and `nammaoffice-worker:before-admin-ui-20261002`.

The release introduces no schema changes. Application rollback can preserve subsequent database activity. Do not restore a database backup over new user changes without reviewing them.
