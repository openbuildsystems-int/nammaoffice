# CMS consistency and access verification

Local review: 20 September 2026. No commit, push or remote deployment.

## Changes

- The homepage hero uses the same 1280px container and horizontal padding as the header and main site. Publishing a promotion previously expanded it to 1440px. The original rotating banner remains, with a 60/40 desktop split when a poster is present and a stacked phone layout.
- Posters preserve their aspect ratio in auto mode, have a bounded height, and retain the administrator's frame, crop and alignment settings. Image-only posters no longer acquire a surrounding dark card. Headline sizing fits the narrower column. Hero arrow keys only apply when focus is inside the hero.
- All franchise centre/city figures, its network city list, homepage story, header, footer, location showcase and homepage statistics use published CMS locations. Cities count once regardless of the number of centres. Drafts and archived/trashed centres do not inflate totals.
- Shared location data refreshes on public route changes and returning to the tab. Closely spaced focus events are coalesced, including a trailing refresh after a quick tab switch. Temporary network failures retain the previous directory. This uses PostgreSQL, with no Blob listing or idle public polling.
- Removed fixed city lists and obsolete financial-year wording in shared descriptions, franchise copy, manifest and related page descriptions. Homepage organization schema receives the actual published city list.
- Admin tabs recheck access on focus, visibility changes and once per minute while visible. Expired/revoked sessions navigate to login and clear cached admin pages. Every protected server page/API independently checks the account's current access; the browser check is not the security boundary.

## Verified role boundaries

> Superseded on 2026-09-28: the CMS now has two roles, Administrator and Member (see [VPS operations](./vps-cms.md#architecture-and-permissions)). The table below records the three-role model as verified on 20 September.

| Role | Content | Team and administration |
| --- | --- | --- |
| Author | Own blog, news and client-story drafts; own media; submit for review | Own account security; no publishing, locations, logos, testimonials, promotions or user management |
| Editor | Review and publish content; manage locations, logos, testimonials, promotions and media | Own account security; no team management, activity log or enquiries |
| Administrator | All editor capabilities | Invite staff; change roles; disable/enable accounts; reset passwords; revoke sessions; view activity and enquiries |

Role changes, disable and revoke actions invalidate existing sessions. Re-enabling an account does not revive its old session. The last active administrator cannot be demoted or disabled. Direct URLs and API requests enforce these rules, independently of hidden navigation links.

## Local evidence

- Production build, TypeScript and ESLint passed.
- Unit tests: 41 passed; 4 optional legacy Redis tests skipped.
- CMS HTTP checks: 112 passed.
- Additional role/page/API checks: 122 passed, covering all 13 protected admin pages and privileged APIs.
- Location/SEO HTTP checks: 43 passed.
- Public-form checks: 41 passed, with outbound delivery mocked.
- Google identity policy fixtures: 11 passed. These use a local identity fixture, not real Google credentials.
- Full browser suite: 29 passed. The 3 new consistency/access scenarios passed again after the final focus-refresh adjustment.
- Tests publish two centres in one new city, verify drafts do not alter counts, verify the second centre does not duplicate the city, and archive both while observing the open franchise page. Homepage story and footer are checked too.
- Browser tests use the actual Team & access controls to change a role and disable/enable the account, then check the other open tab and direct access after another sign-in. Existing tests also accept a locally generated invitation and exercise author review workflows.
- Docker: 50 page/viewport scans found no automated WCAG A/AA violations, JavaScript errors, broken images or horizontal page overflow.
- Additional Docker hero measurements passed at widths 320, 390, 768, 1024, 1440 and 1920. Hero/header container edges match. Poster dimensions remain inside the container.
- Docker franchise currently reports 11 centres and 6 cities, matching its published local demo dataset. This is not a fixed value.

Private logs and screenshots are under `.local/consistency-*`. Full suite evidence is `.local/consistency-verification-final.log`; the final targeted rerun is `.local/consistency-targeted.log`. Tests use a separate local verification database and preserve the Docker review content.

## Review environment and limits

Website: http://127.0.0.1:3014

Administration: http://127.0.0.1:3014/admin

Docker project: `nammaoffice-local-check`. PostgreSQL and uploaded media persist in Docker volumes. Existing credentials remain in the private `.local/docker-admin.json` and `.local/docker-demo-accounts.json` files.

Real Google sign-in still needs the organisation's OAuth configuration and approved staff addresses/domain. Local email invitations/reset links remain in the local outbox; external mail delivery was not exercised. Creating staff accounts is invitation-only even when a domain is allowed.

Zoho's booking/service venue options remain tied to its external form configuration. Publishing a CMS centre updates the website and contact links; enabling that centre in Zoho booking forms still requires configuring the corresponding Zoho options.

Automated checks and inspected screenshots establish the tested behaviour; they do not guarantee every browser, artwork shape or external integration is bug-free. Review the new poster layout with the client's actual event artwork before server migration.
