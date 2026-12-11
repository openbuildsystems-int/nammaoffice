# Proposal location save correction — 6 October 2026

Release `20261006-proposal-location-code` is deployed to https://staging.nammaoffice.com.

The reported raw pattern error came from validation of the manually entered location key in Proposal settings. New-location input was only trimmed and lowercased before being sent to a strict code validator, so spaces and other common characters could produce an unexplained regular-expression error. Parking fields do not use this validator.

The location editor now asks for the display name and location details without a technical key field. The server creates a bounded internal code automatically, including for short, long and non-Latin names. Concurrent duplicate-name creation produces distinct codes without overwriting either location. Existing codes, UUIDs and historical proposal snapshots stay unchanged when location details are edited.

Older clients may still submit a code: common separators and case are normalized, blank means automatic, invalid explicit codes receive clear location-specific guidance, and an explicit duplicate returns a useful conflict message. Updates accept existing legacy code metadata without revalidating or rewriting it.

Validation appears persistently inside the form, focuses the relevant input and keeps entered details intact. Pending saves disable the form and prevent duplicate submissions. API failures allow a retry without re-entry.

## Verification

- Production Next.js build and staging web/worker image builds passed.
- Full ESLint, TypeScript and whitespace checks passed.
- All 17 browser scenarios passed: six new location/API regressions plus eleven existing proposal workflow, RBAC and privacy cases.
- Coverage includes simultaneous same-name requests, punctuation, one-character and non-Latin names, 120-character names, blank codes, invalid and duplicate explicit codes, legacy edits, stale revisions, denied employee writes, pending-save locking and failure recovery.
- Existing employee approval/rejection and administrator self-approval of new/regenerated proposals passed.
- Desktop and mobile forms and the visible inline error were visually reviewed.
- Live health, login and homepage returned HTTP 200; web is healthy and worker is running.

All mutating tests used an isolated local database and local captured email. No live test accounts, content, locations, proposals or emails were created. The temporary verification database/media were removed and the prior local configuration restored.

Fingerprints across 17 protected data tables match immediately before and after deployment, including all four current accounts, content, media, proposals, PDF files, comments and configuration. No migration, reset or seeding ran on staging. Production was not deployed.

Fresh database/media backups and rollback images are retained at `/srv/nammaoffice-backups/20261006-before-proposal-location-code`. Private evidence is in `.local/proposal-location-code/`.

Refresh Proposal settings before retrying the location save.
