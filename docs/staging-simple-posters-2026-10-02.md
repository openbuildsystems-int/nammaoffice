# Simplified homepage poster editor

The promotion editor now supports the everyday task directly: upload artwork, see the complete poster, and publish it. It no longer presents event copy, a separate mobile poster, crop/frame/alignment controls, priorities, date scheduling, duplicate previews, or a publishing sidebar.

The editor fills the internal name and accessible description from the image filename. Optional details contain only a description and a destination link. Drafts save automatically, including recovery after an interrupted save. Publishing and uploading show progress and prevent duplicate submissions. Removal uses the shared accessible confirmation dialog.

The navigation and list call this section **Homepage posters**. List rows include artwork thumbnails. The article editor loads only when an article needs it.

## Publication and compatibility

Newly published posters show the complete artwork on every screen, with no required expiry. The latest poster published through the simplified editor takes precedence on the homepage. Removing it allows another eligible published poster to appear.

Existing published revisions remain unchanged until an editor explicitly updates them. Legacy dates and priority behavior remain supported for those revisions. Poster normalization occurs on the server as well as in the editor. No database migration is required. Homepage expiry timers handle posters without an end date.

Homepage posters access permits editing and publishing. Uploading new files still requires Media library access. Staff with only poster access can select existing images. Super admins and admins retain their existing access.

## Staging release

Target: `https://staging.nammaoffice.com`

Release: `/srv/nammaoffice-releases/20261002-simple-posters`

Previous release: `/srv/nammaoffice-releases/20261002-granular-rbac-dialogs`

Database, environment and previous image backups: `/srv/nammaoffice-backups/20261002-before-simple-posters`

Verified on the local production build:

- TypeScript, focused ESLint and production build passed.
- 57 unit tests passed; four unrelated legacy Redis tests remain skipped.
- 14 PostgreSQL selection checks and 43 poster HTTP checks passed.
- 25 browser scenarios passed, covering simple uploads, full artwork, optional details, permissions, retry/cancellation states, draft recovery, legacy expiry, logo cropping, shared layout and rich dialogs.

Live staging verification passed 38 checks at 1440, 768, 390 and 320 pixels. The actual linked poster draft was inspected before and after; its data, version and publication state were unchanged. No test published or replaced that poster. The ten proposal samples remain present. No browser exceptions, native dialogs or horizontal overflow were observed.

The editor now has zero visible mandatory text/date inputs; the previous page had 11 visible input controls. Optional description and link remain in a disclosure. All 125 changed deployed source files matched their verified local counterparts. Temporary verification credentials were removed after the account was disabled and its sessions revoked.
