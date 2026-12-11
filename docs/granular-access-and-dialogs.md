# Section access and application dialogs

The staff hierarchy remains **Super admin → Admin → Staff**. Super admins manage administrator accounts. Admins manage staff. Both administrator roles have all sections. Staff have no section access by default and can use only assigned sections.

## Assigning access

Open **Team & access**. In a staff member's row, choose **Edit access**, select the required sections and choose **Save access**. Cancelling or closing the editor does not change permissions. Saved access changes revoke the person's current sessions; their next sign-in uses the new permissions.

Each section has its own grant:

| Section | Grant |
| --- | --- |
| Blogs | `blogs` |
| News | `news` |
| Case studies | `case_studies` |
| Client logos | `logos` |
| Testimonials | `testimonials` |
| Hero promotions | `promotions` |
| Locations | `locations` |
| Media library | `media` |
| Proposal generator | `proposals` |
| Enquiries | `enquiries` |

A content section grant allows managing that section's drafts, revisions, publishing, scheduling and trash. It does not grant access to other content sections. Proposal ownership and administrator approval rules continue to apply.

Content editors can select existing ready images from the shared picker. Uploading, cropping, trashing, restoring, retrying image processing, and downloading original files require **Media library**. Publicly published image previews remain public.

Page navigation and overview cards reflect the grants. The server separately checks lists, stored record kinds, revision history, every mutation, and status counts. Content and media mutations recheck permissions while holding a database lock, so an access change cannot slip past a queued write. New grant assignments reject the retired `content` value.

## Migration

Migration `012-granular-content-access.sql` expands existing `content` grants into the eight website/media sections without changing roles or other grants. Sessions belonging to converted staff accounts are revoked. New staff receive no grants by default.

The previous application expects the retired `content` grant. Rolling back only its image is not a complete permissions rollback. Use a compatible application revision or review the database snapshot and subsequent changes before restoring it. Never expand a newly restricted section grant to all content as a rollback shortcut.

## Dialog behavior

Application-triggered confirmation, alert and text prompts use styled dialogs with contextual copy, visible focus, keyboard trapping and focus return. Destructive actions initially focus Cancel. Pending confirmations disable repeat submission and dismissal; errors remain in the dialog for retry or cancellation.

The article editor uses an inline-validated link dialog. HTTP, HTTPS and email links are supported; an empty value removes the selected link.

The application no longer installs a native `beforeunload` warning. Content changes are remembered immediately in browser storage, scoped to the account, section and record, with a seven-day expiry. Recovery also works after closing and reopening a tab in the same browser. Autosave and in-application navigation saving continue. Saved or explicitly discarded snapshots are removed with ownership checks, and a newer server revision is handled as a conflict. Browser storage must be available for recovery; clearing browser data removes local snapshots.
