# Production location photos — 10 December 2026

Based on production commit `481b810ad88ebcccbe21f495c423bafde7bf5a75`, independently of the CMS/staging workspace.

Added 12 owner-supplied photos to each gallery: Salem TIDEL NEO, Salem SS Towers, Erode Texvalley, and Tirupur TIDEL NEO. The new photos appear first; existing photos remain available. Erode and Tirupur city covers now show their own centres. Location text, addresses, routes, and functionality are unchanged.

Sources:
- Salem TIDEL NEO: https://drive.google.com/drive/folders/1M-z9yQtgdoh3Go3Lgccjg_hWOsNooY-Q
- Salem SS Towers: https://drive.google.com/drive/folders/1j1T_2gYLQbLW6If-peghVQgsHGJOTo9Y
- Erode: https://drive.google.com/drive/folders/1pScFYQCsYTjnNISB5DYR8NhEZecOw-QF
- Tirupur: https://drive.google.com/drive/folders/1rprTuiTJwDGOLFaPZEtZrVDWV6pX1-M2

Reviewed all 347 source previews and selected varied views while avoiding repeated and motion-blurred frames. The selected originals total 353,615,827 bytes. Auto-oriented, aspect-preserving WebP copies at up to 2000 pixels total 9,530,600 bytes; no generative edits. Images are served locally and do not depend on Drive availability.

Release: `/srv/nammaoffice-production-releases/20261210-location-photos`.
Rollback: run the previous release's Docker Compose configuration (`20261209-location-addresses`) with `/etc/nammaoffice/production.env` and its `release.env` using `up -d --no-build --wait web`.

Source commit: `330b661`, pushed on `fix/production-location-photos` to `openbuildsystems-int/nammaoffice`. Isolated source checkout: `.local/production-photos-2026-12-10/site`. The main workspace contains a separate, newer CMS/staging implementation and was not deployed.

Validation: production build, TypeScript, exact SHA-256 checks of all 48 served assets, and browser checks at 1440px and 390px for all four galleries, including image load, overflow, viewer opening, next-photo navigation, and closing. Backup: `/srv/nammaoffice-production-backups/20261210-location-photos`. Existing gallery images remain behind the new images.
