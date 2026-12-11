# Compact admin navigation — 4 October 2026

Release `20261004-simple-navigation` is deployed and simplifies the admin workspace at https://staging.nammaoffice.com.

## Navigation

The sidebar has five top-level choices for administrators:

- **Proposal generator**
- **Locations**
- **Content**: Blogs, News, Case studies
- **Website**: Homepage posters, Client logos, Testimonials, Media
- **Settings**: Team & access, Activity log, Account security

Overview and Enquiries are removed from the menu. View website remains a quiet footer link. Only one group expands at a time, and opening a page reveals its active group. Each child uses its existing module permission; empty groups are hidden. No access grants or content were removed.

Ordinary login and the brand link open the first section the current user can access. Administrators land on Proposal generator; staff with no visible module land on Account security. Explicit proposal review links still return to the selected proposal after login. The unused Overview dashboard no longer runs its data request on ordinary login.

On phones and tablets up to 800px, a compact current-section row and Menu button replace the long navigation list. The drawer supports keyboard focus trapping, Escape, safe focus return, desktop resizing, and 44px touch targets. Navigation and sign-out retain draft saving and failure recovery.

## Verification

| Check | Result |
| --- | --- |
| Production Next.js build and staging Docker images | Passed |
| ESLint, TypeScript and whitespace checks | Passed |
| Navigation, safe-return and permission unit checks | 16 passed |
| Production-mode CMS HTTP checks | 125 passed |
| Cross-page and API access checks | 121 passed |
| Affected browser scenarios | 67 unique cases passed across initial and focused runs |
| Live health, login and homepage | HTTP 200 |

Browser coverage includes the three roles and granular staff grants, hidden empty groups, no-module accounts, default login landing and explicit review links, keyboard disclosures, active links, draft saving and failed-save recovery, account switching and session revocation, employee-to-admin approval, and administrator self-approval of new and regenerated proposals. Layout checks cover desktop, tablet, phones down to 320px, 200% reflow, short windows and long account names.

The initial browser run passed 63 of 65 cases and caught document overflow on two 320px table pages. A screen-reader-only Actions label was positioned outside the table's scrolling container. Giving that container a positioning context fixes the overflow while retaining the accessible label and horizontal table scrolling. After rebuilding, all 26 focused layout/navigation checks passed, including both failed cases and two added resize/scroll cases. Desktop and mobile open/closed screenshots were visually reviewed.

All mutating checks used an isolated local database and local captured email. No live test accounts, content, proposals, approvals or emails were created. Live role checks evaluated the deployed shared navigation helper read-only; authenticated browser scenarios ran locally against the production build.

## Deployment and preservation

The web container is healthy and the worker is running. Both active staging accounts pass the deployed navigation policy: the current super admin sees all administrator links, while the current proposal employee sees Proposal generator and Account security. Existing proposal review and self-approval behavior is preserved.

Fingerprints across 17 data tables are identical immediately before and after deployment, covering users, authentication accounts, content, media, proposals, stored PDF files, comments, revisions and module settings. This update runs no migration or seeding. Enquiries remain stored and subject to their existing access rules; only their menu entry was removed.

Database/media backups and rollback image references are retained at `/srv/nammaoffice-backups/20261004-before-simple-navigation`. Production was not deployed.

Refresh the staging admin page to load the new menu.

Private execution evidence: `.local/simple-navigation/`.
