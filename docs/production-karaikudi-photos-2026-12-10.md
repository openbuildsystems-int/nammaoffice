# Karaikudi production gallery — all 19 photos

Includes all 19 JPEG files supplied in `/Users/praveen/Downloads/karaikudi`, each exactly once. All source byte hashes, decoded pixel hashes and published image hashes are unique. Similar angles are intentionally retained as requested by the owner. The existing seven lead photos keep their URLs and order; the remaining 12 follow them.

The hero displays three photos and the gallery displays the other 16. The full-screen viewer contains all 19. The city listing uses the reception photo as its cover. WebP conversion preserves aspect ratio and orientation without enlargement.

Release: `/srv/nammaoffice-production-releases/20261210-karaikudi-all-photos`.
Previous release/rollback: `/srv/nammaoffice-production-releases/20261210-karaikudi-photos`.

Source: commit `ec77e67`, branch `fix/production-karaikudi-photos` in `openbuildsystems-int/nammaoffice`. Local production checkout: `.local/karaikudi-photos-2026-12-10/site`. This supersedes the earlier seven-photo selection, which was too narrow for the owner's request. All 19 original filenames are matched one-to-one in the manifest, and all 19 decoded pixel hashes and output file hashes are unique.

Verified live: all 19 files return exact expected image hashes; desktop and mobile each render exactly 19 unique gallery entries. Opening photo 19 confirms “Photo 19 of 19”; viewer next/close, image loading, city cover, and production health checks passed.
