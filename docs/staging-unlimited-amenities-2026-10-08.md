# Amenities without count caps — 8 October 2026

Release `20261008-unlimited-amenities` is deployed at https://staging.nammaoffice.com, following `20261008-client-proposals`. Production has not been changed.

## Changes

- Removed amenity count caps from proposal location settings, individual proposals, the shared catalogue and website locations. Name validation and duplicate checks remain.
- Selectors display the selected count, such as **12 selected**, without a maximum. Importing a website location retains its entire amenity list.
- The PDF amenities section uses two columns of rows that paginate naturally. Column headings, document headers and page numbers repeat on continuation pages. Location, parking, facilities and inclusion notes remain together after the amenity list.
- Existing selections and stored proposal PDFs are preserved. This change requires no data migration or seeding.

## Verification

- Production build, TypeScript, targeted ESLint and whitespace checks passed.
- 65 Python renderer tests passed, including 17 and 80 long amenity labels in both draft and final PDFs, complete labels, repeated page headers and preserved document sections.
- 12 targeted unit tests passed, including importing all 501 amenities from a website location and existing duplicate/name validation.
- Two browser regression tests passed against a disposable local database: catalogue beyond 500, site save/reload with 82 selections, proposal generation with 83 selections, desktop/mobile layout, and website location save/reload with 31 custom amenities.
- All eight pages of the long-list sample PDF were visually inspected. Amenity text positions were also checked against page bounds. Existing representative short-list PDFs remain five pages.
- The browser-generated six-page PDF retained all 83 selections. A separate container using the deployable Linux image generated a seven-page PDF with all 80 long labels present exactly once; its amenities pages were visually reviewed.

Initial verification caught a removed-limit type reference and two fixture issues (a missing opening-hours value and a selector shared by location and amenity buttons). These were corrected before the passing checks above.

Private verification and deployment evidence is retained under `.local/unlimited-amenities/`.

## Deployment and preservation

The web and worker images were rebuilt and activated without migrations, seeding or imports. SHA-256 fingerprints of all rows in 17 protected tables match immediately before and after activation, including accounts, locations, selected amenities, proposals and PDF bytes. Staging database health, homepage and login return HTTP 200, and the application and worker are healthy. Desktop/mobile browser checks confirm the settings page still requires sign-in and the shared catalogue endpoint rejects unauthenticated access.

Database/media backups, runtime configuration and previous image IDs are retained at `/srv/nammaoffice-backups/20261008-before-unlimited-amenities`. The previous release remains available for rollback. All 778 deployed source files match the tested workspace. The disposable local verification database/media were removed, the previous local configuration restored, and the local database returned to its original stopped state.
