# Coimbatore centre — 11 December 2026

Adds Coimbatore and its ECONXT-NNS centre at `/locations/coimbatore/econxt-nns`.

Address supplied by the owner: Namma Office Private Limited, ECONXT-NNS building, 2nd Floor, Nehru Nagar West, Kalapatti Main Road, Coimbatore, 641014.

All 17 supplied JPEG photos are included exactly once, with the wide office view first. WebP copies preserve orientation and aspect ratio, are limited to 2000 pixels without enlargement, and total approximately 8 MB. The two supplied videos are not part of the photo gallery. No coordinates, opening hours, prices or facility promises were invented; visitors are invited to contact the existing NammaOffice team.

The city page uses the office photo. Existing homepage facility image choices remain unchanged. Centre/city counts, directory navigation and sitemap entries follow the published CMS location.

Fresh databases receive the centre through the normal repository location seed. Existing databases require the explicit, additive importer:

```sh
node --import tsx scripts/studio/import-repository-location.ts coimbatore econxt-nns
node --import tsx scripts/studio/import-repository-location.ts coimbatore econxt-nns --apply
```

The first command validates without writing. The second publishes one location in a transaction. If its deterministic ID or slug already exists, it leaves the record unchanged, including staff edits or archival state. It does not rerun all seeds or replace existing content. Deploy the new image assets before publishing the entry.

Production release: `/srv/nammaoffice-production-releases/20261211-coimbatore`. Backup/evidence directory: `/srv/nammaoffice-production-backups/20261211-coimbatore`. Use the release's `compose.yml` and `release.yml` with project `nammaoffice-live` and `/etc/nammaoffice/production-cms.env`. Previous release: `20261211-cms-launch`; retain its images and the existing database/media volumes.

Private photo manifest, checks and screenshots are under `.local/coimbatore-2026-12-11/` in the authoring workspace. GitHub CI remains verification-only; production deployment is manual.
