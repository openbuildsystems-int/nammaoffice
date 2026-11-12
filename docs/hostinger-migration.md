# Production migration to Hostinger — 12 November 2026

Status: application deployed and verified on Hostinger; public DNS and HTTPS cutover are pending Wix account access. `nammaoffice.com` and `www.nammaoffice.com` still serve Vercel.

## Deployed application

- Existing Hostinger VPS: `201.18.211.17` (`srv2017259.hstgr.cloud`).
- Release: `/srv/nammaoffice-production-releases/20261112-vercel-migration`.
- Container: `nammaoffice-production-web-1`, image `nammaoffice-production:20261112`.
- Private listener: `127.0.0.1:3002`; the existing staging application remains on port 3000.
- Runtime environment: `/etc/nammaoffice/production.env`, readable only by root. Existing production admin credentials were verified against Vercel and preserved.
- Persistent logo data: `/srv/nammaoffice-production-data/clients` (container UID/GID 1001). Do not remove this directory when replacing a container.
- Source baseline: live Vercel deployment `dpl_Dzy1j6xCXR2gmwLkAdAaP8sgDgHM`, commit `39c98930ebed2e5c37dd5a137ca0eb7e2740dffc`. The newer CMS branch is not part of this migration.

Vercel Blob returned HTTP 403, `Your store is blocked`. Its inventory contains only `clients/manifest.json`. The 36 entries actually served by the live homepage were exported and match the committed list exactly; every logo uses an existing local image. The inaccessible Blob manifest has not been claimed as recovered. Keep the Vercel store for later recovery/comparison until it is accessible.

Logo edits now use an atomic manifest on persistent disk and immutable image URLs under `/media/clients/`. Concurrent edits are serialized in the single web process. Original uploads remain private on disk. The runtime has no Vercel environment variables or Blob SDK. Zoho iframe URLs, submission endpoints and analytics configuration were preserved.

## Verification completed

- Production Linux Docker build and TypeScript check passed.
- Affected-file ESLint and three storage regression tests passed.
- All 35 checked live routes matched Hostinger for status, title, canonical URL, iframe URLs, robots metadata and image URLs.
- Existing admin login, unauthorized API rejection, logo processing/upload, media serving and Next image optimization passed.
- A test logo survived a container restart, then was removed. The manifest returned to all 36 original entries exactly; test artwork was removed from disk.
- All 444 deployed source/asset files matched the transfer manifest.
- Production container health and existing staging health passed.
- Caddy candidate configuration validated; it has not replaced the active configuration.
- No real enquiry, email or external form submission was sent. These checks verify that the same live form integrations are rendered; they do not constitute a new end-to-end Zoho submission test.

Private migration evidence is in the parent directory of this checkout, including the route comparison, storage verification, DNS snapshot, build log and source manifest. Secret environment files must stay outside Git.

## Remaining cutover

DNS is authoritative at Wix (`ns14.wixdns.net`, `ns15.wixdns.net`). Preserve nameservers, Google Workspace MX records, verification TXT records, staging and other unrelated records.

| Record | Current | Destination |
| --- | --- | --- |
| Apex A (`@`) | `76.76.21.21` | `201.18.211.17` |
| `www` CNAME | `cname.vercel-dns.com` | `nammaoffice.com` |

The apex TTL is 1800 seconds; `www` is 3600 seconds. Existing caches can continue using Vercel during propagation. Keep the old Vercel deployment available for rollback.

The prepared proxy file is `/etc/caddy/Caddyfile.nammaoffice-production-ready`. It preserves the existing staging and automation configuration and adds the two production names on port 3002. Recheck the active Caddyfile against the saved backup before installing it, so unrelated edits are not overwritten. Activate/reload Caddy in coordination with DNS; validate trusted public HTTPS certificates for both names before declaring the migration complete. Certificates have not been issued for this new destination yet. DNS validation can be used to obtain certificates before changing A/CNAME records if the Wix login is available.

After cutover, repeat the public route, media, admin access and form iframe checks; confirm DNS and responses reach Hostinger and that production is indexable. Disable the legacy GitHub `Deploy production` and `Deploy preview` workflows after the new destination is accepted. They currently remain active, and GitHub main still contains the Vercel version. Publish/merge this isolated migration branch as part of completing the source/deployment handover; do not merge the unrelated CMS work.

## Recovery

Before-migration configuration and data backup: `/srv/nammaoffice-production-backups/20261112-before-migration`. The active Caddyfile has not been changed. Restore the two DNS records above to their previous values if necessary; the original Vercel deployment and domain mappings are retained. Preserve any new Hostinger logo edits before rollback because the old Vercel site cannot read the new disk manifest.

For subsequent application restarts, use the release directory and:

```sh
docker compose --env-file /etc/nammaoffice/production.env up -d --no-build --wait web
```

Back up the persistent data directory and the private runtime environment separately before replacing a release. This migration created an initial data backup; it did not configure a new off-server backup schedule.
