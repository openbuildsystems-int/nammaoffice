# Production CMS launch — 11 December 2026

Production is live at https://nammaoffice.com and https://www.nammaoffice.com with the full current admin, Opportunities/job portal, proposals, reimbursements, AI Review, content management, SheRise and iShoot application.

## Preserved and imported

- All 36 existing production client logos, with byte-identical display images.
- All 12 production locations, their current addresses and galleries, including SS Towers and all 19 Karaikudi photos.
- The existing homepage facility photo sequence, rather than staging's per-location gallery images. Verified identically at 1440px and 390px.
- The production QR enquiry page at `/workspace-enquiry`, its Google Form embed and QR artwork. This page was absent from the staging release and was explicitly merged.
- Production analytics and Zoho form configuration.
- Real proposal company settings, nine pricing/location records and 68 addons from staging.

The only staff account is **uitpraveen@gmail.com**, enabled as **super_admin**, using its existing staging password. No staging sessions or other accounts were copied. The generated bootstrap password file and temporary verification session were removed.

Business modules launched empty: no sample jobs, companies, candidates, portal users, applications, proposals, reimbursements, AI review records, promotions or enquiries. Staging's own data was not deleted. AI Review retains the existing disabled/unconfigured provider state; enabling it requires provider credentials in its settings. Reimbursement approvers and additional staff can be configured by the super admin. Existing mail transport settings were carried over, but no test email, application, enquiry or paid AI request was sent during launch verification.

## Release and operation

- Server: `201.18.211.17`.
- Release: `/srv/nammaoffice-production-releases/20261211-cms-launch`.
- Current pointer: `/srv/nammaoffice-production-current`.
- Compose project: `nammaoffice-live`; separate database and media volumes.
- Web: `127.0.0.1:3019`; Caddy sends both production hostnames here.
- Private runtime configuration: `/etc/nammaoffice/production-cms.env`.
- Pinned image tags: `nammaoffice-live-web:20261211-cms-launch` and `nammaoffice-live-worker:20261211-cms-launch`.

Restart this release with its pinned images:

```sh
cd /srv/nammaoffice-production-releases/20261211-cms-launch
docker compose -p nammaoffice-live -f compose.yml -f release.yml \
  --env-file /etc/nammaoffice/production-cms.env \
  up -d --no-build --wait web worker
```

Never remove the database/media volumes. Do not use the staging project name or environment file for production.

## Backup and rollback

Backup directory: `/srv/nammaoffice-production-backups/20261211-cms-launch`. It contains the previous Caddy configuration, legacy production data/configuration, new production database dump and media archive, private configuration, source checksums, build logs and rollback script. The database dump was restored into a temporary database and verified to contain all 48 content records before cutover; the temporary database was then removed. Database/media copies were also downloaded to the private local evidence directory and their SHA-256 checksums verified.

The old production application remains healthy on port 3002. Staging remains on port 3000 with its previous image/start time unchanged. DNS was not changed.

If rollback is necessary:

```sh
bash /srv/nammaoffice-production-backups/20261211-cms-launch/rollback.sh
```

The script first saves the new production database and media, then restores the previous proxy routing. It does not discard new records. The old app does not display CMS records created after launch; preserve and reconcile those before any later migration.

## Verification

- 203 unit tests passed; four existing environment-dependent cases skipped.
- Merged-source TypeScript, affected-file ESLint and final Linux production build passed.
- 41 public routes passed live, including the old sitemap routes, new pages, QR enquiry page and production SEO/analytics checks.
- 20 authenticated module/page/API checks passed both before and after cutover; unauthenticated admin data requests were denied and the public talent directory remained private.
- 18 desktop/mobile admin and public-page browser checks passed live without page errors.
- Five updated location galleries passed desktop/mobile viewer checks before cutover.
- All 73 facility/new gallery image assets and 36 logo display images matched production source bytes over live HTTP.
- Sole super-admin role, empty business tables, worker heartbeat and both production HTTPS health endpoints verified.

Private evidence, screenshots, scripts, source snapshots and off-server backup copies: `.local/production-cms-2026-12-11/`. The source preservation changes were also merged into the working tree. The complete application is being published to `main` with verification-only GitHub Actions (unit tests and production build); this Git publication does not redeploy the live application.
