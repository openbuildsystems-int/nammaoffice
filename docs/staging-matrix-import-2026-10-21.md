# Requirements matrix import — staging, 21 October 2026

The user-authorized import is applied to the proposal generator at https://staging.nammaoffice.com/admin/proposals?view=settings#locations. It adds seven workbook locations, 21 shared amenity categories and 68 premium addon definitions. Each site's included amenities, service details, operating hours and available addons come from its own worksheet. This was a database configuration update using the already deployed application; no rebuild or service restart was needed.

| Worksheet | Proposal location | Included amenities | Available premium addons | Status |
| --- | --- | ---: | ---: | --- |
| Erode | Texvalley, Erode | 18 | 54 | Active |
| Balaji Tower | Balaji Tower (Ramakrishna Road), Salem | 18 | 50 | Active |
| Salem Tidel Neo | TIDEL NEO, Salem | 18 | 53 | Active |
| Tiruppur | TIDEL NEO, Tirupur | 18 | 54 | Active |
| Rajeshwari tower | Rajeshwari Towers, Salem | 18 | 53 | Active |
| SS tower | SS Tower | 18 | 53 | Inactive; city/address pending |
| Trichy Asha Grand | Asha Grand, Trichy | 17 | 53 | Active |

The six active imports use addresses from the matching published staging location records. SS Tower has no matching directory entry and the sheet provides no city/address; its selections are saved, but it is excluded from new-proposal choices until the address is confirmed. No placeholder address was used. Existing PLA Complex, Trichy is a separate location and was preserved, giving eight proposal locations in total.

## Source interpretation

Source: `Namma_Office_Standard_Coworking_Requirement_Matrix.xlsx 6.xlsx`, SHA-256 `db90c443a5d6647bd1bba0b2dd2831a50005263545df3d5808eed24fd6988f96`. The current workbook's 648 relevant cells across nine worksheets were independently compared with the extraction. The structured source is `data/proposal-requirements-matrix.json`.

- Site selections follow the site's worksheet, including its NA exclusions. Asha Grand has no included meeting room. Detailed allowances are saved as amenity notes and appear in generated proposals.
- Erode's included discussion-room allowance is limited to private cabins and availability. Its 12-seat boardroom is a separately selectable paid addon. The sheet's ₹1,500/hour figure does not establish whether GST is included, so the numeric quote price remains unconfigured pending confirmation.
- Balaji's D4 cell lists UPS extras despite appearing in the DG row. The extracted selection was corrected to use those UPS services without inventing three DG addons. A source regression assertion covers that distinction.
- All shared addon prices, location price overrides and new location seat rates remain null. Missing prices remain visibly marked as needed; they are not silently treated as free. No consistent approved price schedule is provided by the workbook.
- New location agreement terms remain unset and use the existing company defaults. Existing company details, terms, rates and location configuration were preserved.

The stored company amenity list has 61 entries; the application's shared list also incorporates its existing website amenities and removes case-insensitive duplicates, exposing 68 distinct choices. The 68 premium addon definitions are a separate catalogue.

## Verification

The import was first applied to a temporary database restored from a full staging backup. It uses a transaction, catalogue/directory locks, a baseline comparison and a source-hash marker. Repeating it creates no duplicates or overwrites. A separate rehearsal changed a shared price and set a location override to zero; rerunning preserved both administrator edits.

Checks passed:

- Four source/pricing tests, affected-file ESLint and whitespace checks.
- Exact amenity notes, addon selections, address and operation comparisons for all seven imported configurations; six complete configurations pass the renderer's location schema. SS Tower is intentionally incomplete and inactive.
- Browser checks against the deployed web image connected to the isolated database: all seven location editors, selected addon tags and removal controls, missing-price fields, shared catalogue and searchable proposal locations. All seven editors fit 1440, 390 and 320 pixel widths. SS Tower is excluded from new proposals. No browser errors occurred; representative screenshots were visually inspected.
- Six fictional proposal PDFs rendered in the actual Linux image with networking disabled, with 232 content assertions covering addresses, amenities, detailed allowances and operating hours. GST labels and omission of the seat-allocation section passed. Representative amenity pages were visually inspected. No real proposal was generated for verification.
- The live transaction preserved fingerprints for 28 unrelated business tables and every pre-existing location row. All 13 proposals, 20 versions and 40 proposal files remain intact. Reimbursement data, users, public content and company settings were preserved.
- Live read-only proposal bootstrap checks passed for all five eligible active staff accounts. The persisted configuration matched the reviewed import plan exactly. The repeat live import performed no writes. The web container remained healthy and the public health endpoint returned OK.

No real test account, outgoing test email, reimbursement or AI call was created on staging. Temporary browser accounts existed only in the rehearsal database.

## Evidence and recovery

The full pre-import database backup is `/srv/nammaoffice-backups/20261021-before-matrix-import/database.dump`; archive contents were checked before applying. The import plan, guarded importer and verification scripts are retained in its private `operations/` directory. They record source workbook hashes, source directory entry/revision IDs, assigned identifiers and the before-import configuration. System audit events record the source for each inserted location and the overall import.

Local evidence is in `.local/staging-matrix-2026-10-21/`: workbook audit, reviewed plan, rehearsal/live results, source checks, browser checks/screenshots and PDF checks. The local demonstration application was left running unchanged. The temporary rehearsal web container, SSH tunnel and database were removed after verification.

For corrections after staff begin using these locations, edit their configuration in the current application. Do not restore the entire old database or delete referenced locations, as that could discard subsequent work. The import marker deliberately prevents reruns from overwriting later administrator edits.
