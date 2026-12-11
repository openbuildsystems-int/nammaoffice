# Module heads and poster hero — 3 October 2026

Target: `https://staging.nammaoffice.com`.

## Changes

- Module heads and notification recipients have separate, responsive panels with compact account rows, selected counts, search, and one save footer. Both Team & access and Proposal settings use the same component.
- Additional email addresses are removable tags. Enter, comma, semicolon and multiline paste add addresses; duplicates are combined. Invalid and excess addresses remain editable. Saving includes an unfinished address, validates the 20-address limit, and prevents duplicate requests. Immediate module switching respects unsaved changes.
- A configured homepage poster gets a dedicated hero with a concise workspace headline, booking links and full artwork. Portrait, landscape and square artwork keep their proportions. Desktop portrait width reaches 480px; mobile fills the available width. The current uploaded portrait grows from 240px to 480px on desktop and from 203px to 358px at a 390px viewport.
- Poster dimensions come from existing media metadata in the server query, reserving the image's space before loading. The workspace carousel remains available when no poster is published; its timers and image layers are inactive in poster mode. Existing promotion framing and mobile variants remain supported.

## Verification

- Local production build, TypeScript and focused lint passed. Unit suite: 67 passed; four existing Redis-dependent checks skipped.
- Promotion-selection SQL: 19 checks, including desktop and mobile media dimensions.
- Fourteen distinct browser scenarios passed across the targeted runs: three email-tag cases, four poster layout/fallback cases, three carousel loading regressions and four proposal approval workflows. The final settings build passed all four affected interaction cases, including pointer/touch Save and immediate module switching.
- Poster layouts checked at 1440px, 768px, 390px, 320px and landscape-phone widths. Visual inspection used the actual staging artwork through a local request substitution; no live artwork or publishing records were modified.
- Browser fixtures use an isolated local database and local mail. Settings and poster publication pointers are restored after tests.
- Live staging verification passed 45 checks with no browser exceptions or API failures. All 89 homepage images loaded and decoded on desktop and mobile, on initial load and reload. Live artwork measurements match the local checks; the configured poster and proposal settings remained unchanged. All 612 deployed runtime files match the locally built source.

## Release

Release: `/srv/nammaoffice-releases/20261003-heads-poster-ui`.
Previous release: `/srv/nammaoffice-releases/20261003-proposal-approvals`.
Backup: `/srv/nammaoffice-backups/20261003-before-heads-poster-ui`.

No database migration is added. Rollback restores the saved web/worker images and previous release symlink. Live checks read existing proposals and settings; tag previews are discarded without saving. Temporary verification accounts are disabled and their sessions and credential files removed afterward.
