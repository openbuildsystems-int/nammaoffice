# Production migration to Hostinger — 12 November 2026

Status: production cutover completed on 12 November 2026. Both `nammaoffice.com` and `www.nammaoffice.com` serve the Hostinger application over trusted HTTPS through Caddy.

## Deployed application

- Existing Hostinger VPS: `201.18.211.17` (`srv2017259.hstgr.cloud`).
- Release: `/srv/nammaoffice-production-releases/20261112-vercel-migration`.
- Container: `nammaoffice-production-web-1`, image `nammaoffice-production:20261112`.
- Private listener: `127.0.0.1:3002`; the existing staging application remains on port 3000.
- Runtime environment: `/etc/nammaoffice/production.env`, readable only by root. Existing production admin credentials were verified against Vercel and preserved.
- Persistent logo data: `/srv/nammaoffice-production-data/clients` (container UID/GID 1001). Do not remove this directory when replacing a container.
- Source baseline: live Vercel deployment `dpl_Dzy1j6xCXR2gmwLkAdAaP8sgDgHM`, commit `39c98930ebed2e5c37dd5a137ca0eb7e2740dffc`. The newer CMS branch is not part of this migration.
- Running application source: migration commit `c324cc4`. Subsequent repository changes document the cutover, replace Vercel workflows with verification, and improve future release packaging; they do not change the running application.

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
- Active Caddy configuration validated and reloaded successfully. Both public hostnames return HTTP 200 from `/api/health`, with trusted certificates and `Via: 1.1 Caddy`.
- All 35 public HTTPS route checks passed after DNS cutover. Production remains indexable; existing staging remains separate.
- Authoritative Wix DNS and the Google and Cloudflare public resolvers returned the new destination. Local requests to both names also reached Hostinger.
- No real enquiry, email or external form submission was sent. These checks verify that the same live form integrations are rendered; they do not constitute a new end-to-end Zoho submission test.

Private migration evidence is in the parent directory of this checkout, including the route comparison, storage verification, DNS snapshot, build log and source manifest. Secret environment files must stay outside Git.

## DNS and HTTPS

DNS is authoritative at Wix (`ns14.wixdns.net`, `ns15.wixdns.net`). Preserve nameservers, Google Workspace MX records, verification TXT records, staging and other unrelated records.

| Record | Previous (rollback) | Current |
| --- | --- | --- |
| Apex A (`@`) | `76.76.21.21` | `201.18.211.17` |
| `www` CNAME | `cname.vercel-dns.com` | `nammaoffice.com` |

The apex TTL is 1800 seconds; `www` is 3600 seconds. Existing caches can continue using Vercel during propagation. The old Vercel deployment and domain mappings are retained for rollback.

The active proxy file is `/etc/caddy/Caddyfile`. It preserves the existing staging and automation configuration and adds the two production names on port 3002. Both HTTP names redirect to HTTPS.

Caddy obtained the production certificates from Let's Encrypt and manages their automatic renewal. A one-time DNS validation helper used the existing Caddy ACME account to prevalidate domain ownership before traffic moved. It did not install a separate certificate service or manually managed certificate. The two temporary validation TXT records were removed after issuance. Renewal can use Caddy's normal HTTP/TLS validation now that DNS points here.

## Source and future deployments

GitHub main contains the isolated production migration. The Vercel Git integration is disconnected, `vercel.json` disables automatic Git deployments, and the legacy production/preview deployment workflows have been replaced by `Verify website`. CI runs the storage regression tests and a production build; it does not deploy. Hostinger releases are manual. The unrelated local CMS work remains on its existing branch.

For a subsequent release, first confirm CI passed for the intended main commit. On the VPS, make a data backup and create a separate release directory:

```sh
release_stamp="$(date -u +%Y%m%d-%H%M%S)"
backup_dir="/srv/nammaoffice-production-backups/$release_stamp"
install -d -m 700 "$backup_dir"
tar -C /srv/nammaoffice-production-data -czf "$backup_dir/data.tar.gz" .
cp -p /etc/nammaoffice/production.env "$backup_dir/production.env"
cp -p /etc/caddy/Caddyfile "$backup_dir/Caddyfile"
chmod 600 "$backup_dir"/*

release_dir="/srv/nammaoffice-production-releases/$release_stamp"
git clone --branch main --single-branch https://github.com/uitpraveen/nammaoffice.git "$release_dir"
cd "$release_dir"
release_commit="$(git rev-parse --short HEAD)"
printf 'WEBSITE_IMAGE=nammaoffice-production:%s\n' "$release_commit" > release.env
docker compose --env-file /etc/nammaoffice/production.env --env-file release.env build web
docker compose --env-file /etc/nammaoffice/production.env --env-file release.env up -d --no-build --wait web
curl --fail --silent --show-error https://nammaoffice.com/api/health
curl --fail --silent --show-error https://www.nammaoffice.com/api/health
```

Inspect the checked-out commit before building if main has advanced since CI was reviewed. Keep previous release directories and image tags for rollback. Use both environment-file flags when restarting these subsequent releases. Caddy does not need to change while the listener stays on port 3002. A container replacement can cause a brief interruption; this is not a rolling deployment setup.

## Recovery

Before-migration configuration and data backup: `/srv/nammaoffice-production-backups/20261112-before-migration`. Restore the two DNS records above to their previous values if a full hosting rollback is necessary. Preserve any new Hostinger logo edits before rollback because the old Vercel site cannot read the new disk manifest. Restoring the old Caddyfile alone will not route public traffic back to Vercel.

To restart or restore the original Hostinger migration image, use its release directory and:

```sh
cd /srv/nammaoffice-production-releases/20261112-vercel-migration
docker compose --env-file /etc/nammaoffice/production.env up -d --no-build --wait web
```

Back up the persistent data directory and the private runtime environment separately before replacing a release. This migration created an initial data backup; it did not configure a new off-server backup schedule.
