# Client proposal changes — 8 October 2026

Release `20261008-client-proposals` is deployed at https://staging.nammaoffice.com. Production has not been changed.

## Changes

- Proposal locations can be searched by name, city/short name or address, with keyboard selection and an empty-results message. Verified with 300 locations and phone layouts.
- Locations and proposals share an amenities catalogue of up to 500 labels. Staff with either module can add amenities. Case and whitespace variants do not create duplicates, including concurrent additions. Saving a location also registers its selected amenities. Published website locations and their structured data show the selected amenities; unpublished changes remain private.
- Proposal settings let each location define a default seat rate and its own agreement period, lock-in, deposit, GST, payment schedule and escalation. Older locations fall back to company terms until configured. Unset rates stay unset; no commercial prices were invented for existing sites.
- New proposals prefill the chosen location's rate and terms. Prices shown in summaries, lists and newly generated PDFs include the configured GST, with an inclusive-tax caption. Editable rate inputs are explicitly before GST. Tax is rounded to paise; ambiguous GST wording is rejected instead of guessing a percentage.
- Rates below the location's standard price show a discount amount and percentage, including the monthly saving. The server obtains the standard rate from the location, so changing request values cannot manufacture a discount. Each generated version freezes its price and reference rate.
- **Clone proposal** opens an editable copy and generates a new reference, version 1 and fresh approval. Existing proposals, versions, PDFs, comments and decisions remain unchanged. Cloning checks source access and rejects stale source versions.
- Newly generated PDFs omit the **Seat allocation** chart. The configuration table and seat count remain. The commercial page accommodates the extra discount rows without covering agreement terms.

Existing PDF files are retained unchanged. Regeneration creates a new version with the updated layout; cloning creates a separate proposal.

## Previously undeployed fixes

The October 6 release was live, but a source comparison found additional local fixes absent from staging. This release also includes those validation and dependency updates: readable field errors for forms and Studio requests, preserved form input and upload state on failure, sign-in response handling, proposal validation, location-directory conversion and image processing with the installed Sharp version.

## Verification

- Production Next.js build, TypeScript, ESLint and whitespace checks passed.
- Unit tests: 132 passed; four optional Redis tests for the retired integration skipped.
- PDF suite: 63 passed. All five representative pages were visually reviewed; a separate Linux container using the deployable image generated real draft/final five-page PDFs and verified GST totals, discounts and removal of the chart. The Linux commercial page was also visually reviewed.
- 38 browser cases verified across new client changes, location editing, numeric validation, proposal approvals/rejections, staff permissions, account switching and public form validation. A shared-amenities fixture initially picked an intentionally invalid location created by another test; selecting a published fixture fixed the test, and its isolated rerun passed. Earlier parallel suites contended over the shared test database; the final suites ran sequentially.
- HTTP checks: 115 proposal/access, 39 validation, 65 authentication, 122 image processing, 42 location/SEO, 47 public-form and 41 proposal-directory checks. External form submissions were mocked. The directory checks rendered ten additional centre PDFs.
- Eight live desktop/phone page visits passed, with decoded visible images, no page errors and no horizontal overflow. Staging database health, homepage and login return HTTP 200. Web is healthy and the worker is running. The shared amenities endpoint requires authentication.

All mutating verification used disposable local databases and captured/mock email. No test accounts, locations, proposals or provider submissions were created on staging.

## Deployment and preservation

The web and worker were rebuilt from the current workspace, including the earlier fixes. No database migration, reset, seeding or import ran on staging. SHA-256 fingerprints of all rows in 17 protected tables match immediately before and after activation, including all four accounts and all proposals, PDF bytes, comments, settings, locations, content and media metadata.

Fresh database/media backups, runtime configuration and previous image IDs are retained at `/srv/nammaoffice-backups/20261008-before-client-proposals`. The previous source release remains available for rollback. Both disposable local databases and their media were removed, and the prior local configuration was restored. All 777 release source files match the workspace. Private validation and deployment evidence is in `.local/client-proposal-updates/`.
