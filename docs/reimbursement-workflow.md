# Reimbursements

The admin workspace includes **Reimbursements** for every active staff account, including staff with no other module grants. Existing module permissions are unchanged. Administrators can inspect all requests; other staff can inspect their own requests and the submitted requests assigned to their review or finance team. Drafts are private to their creator and administrators.

## Initial setup

Open **Reimbursements → Reimbursement settings** as an administrator. Expand a department, assign staff logins to its enabled approval levels, and select the shared finance team. The search matches department and head names. Assigned people appear as removable tags. Save and activate a department when its assignments are complete. Only active staff who have accepted their invitations can be assigned.

The client flow chart supplied on 21 October 2026 is represented by these initial routes:

| Department | L1 | L2 | L3 |
| --- | --- | --- | --- |
| Infra | Akilan | Pavish | Harishankher Selvaraj (VP) |
| Operations - Kongu (Front Desk) | Keerthi | Ops head | Harishankher Selvaraj (VP) |
| Operations - Delta (Front Desk) | Pradeep | Ops head | Harishankher Selvaraj (VP) |
| Sales | Skipped | Pramod | Harishankher Selvaraj (VP) |
| Common Reimbursement | Skipped | Skipped | Harishankher Selvaraj (VP) |

All routes end in finance payment and receipt upload. The chart does not identify the Ops L2 account, finance team, or any login emails. Initial departments are inactive until an administrator maps confirmed logins. Head labels do not grant access or send email. Existing departments with matching names are preserved by the migration; administrators can update their levels and labels explicitly. New departments can enable any nonempty ordered subset of L1, L2 and L3.

Use alternate reviewers and finance staff: a requester cannot approve or mark their own claim paid, and every required approval must be completed by a different person. A department can have several eligible people at each level; the first valid decision completes that level. The application checks the whole remaining route before allowing a reviewer to act, so overlapping teams cannot strand a later approval. Being an administrator alone does not grant approval or payment authority.

Settings apply to new submissions and resubmissions. Existing requests retain their levels, head labels and assignments, including when the requester edits invoice details. To recover a pending request after staff changes, save the new settings, open the request, and use **Reassign pending review** with a reason. Only staff at pending levels and finance change; submitted levels, completed approvals and the original history remain. Deactivating a department prevents new submissions without stopping its existing reviews or reviewer reassignment.

## Staff workflow

1. Enter name, description, invoice number, invoice date, total INR amount and department. Upload a PDF, JPG, PNG or WebP invoice, up to 10 MB. Save a draft or submit directly.
2. The first required reviewers receive email links to the authenticated request. Reviewers can comment, approve or reject with a reason. The requester can edit until the first approval, including Sales at L2 and Common at L3; changes increment the revision, retain earlier invoices and notify reviewers again. The form shows the selected department's heads before submission.
3. The first approval locks invoice details and routes the request through each remaining enabled level. A different person checks and approves or rejects it at each level. The progress display shows the heads, current step and completed decisions.
4. Final approval sends the request to finance. Finance transfers the money outside the application, then records the exact approved amount, transaction reference and transfer date, and uploads the transfer receipt. This application records a completed transfer; it does not initiate bank transfers.
5. Payment locks the record as paid. The requester receives an email and can download the receipt and review the complete history.

A rejection at any approval level allows the requester to correct and resubmit the same request. Resubmission starts all required levels again and clears every previous approval. A comment by itself does not reject or pause the request. The requester can withdraw a draft, a request awaiting its first required approval, or a rejected request. Withdrawn requests cannot be reopened. Paid requests cannot be edited or paid again; comments remain available for follow-up.

On phones, request lists become labelled cards, settings and approval progress stack vertically, and action buttons and staff selection/removal have touch targets. Form controls avoid automatic input zoom on iOS. Validation errors move into view. Document downloads remain authenticated on mobile.

## Integrity and privacy

- Each request has a reference and revision. Stale edits and decisions return a conflict instead of overwriting changes. Transactions serialize workflow actions against account access changes. Request IDs make retries idempotent, including receipt uploads and comments.
- Money is stored as integer paise. Zero, negative and fractional-paise values are rejected. Invoice and transfer dates use the Indian calendar; future dates and transfers predating the invoice or final approval are rejected. The same requester cannot reuse an invoice number and date on another non-withdrawn request.
- Invoices and transfer receipts are stored privately in PostgreSQL, separate from website media. Downloads require current account access, use attachment disposition and disable caching. Original uploaded evidence and previous invoice versions are retained. PDFs are parsed and cannot be encrypted or contain scripts/attached files; images are decoded and limited to 24 megapixels. These checks are format validation, not an antivirus service.
- Every approval level, payment, edit, comment and reassignment has an immutable event snapshot with the actor and time. Global activity records link to each reimbursement; settings changes retain before/after assignments.
- Notification jobs are committed with the corresponding transaction. The existing worker delivers them through the configured local or Resend transport. Emails contain authenticated links, not invoice attachments. Obsolete review messages and disabled recipients are skipped. Provider idempotency, bounded retries, leases and transport-bound retry windows prevent duplicate unsafe resends. Administrators can retry failed notifications from the request; uncertain delivery requires mail-log review.

## Operation

Migration `018-reimbursements.sql` only adds reimbursement tables, indexes and a reference sequence. It does not assign users, change passwords, edit proposal data or seed real requests. Invoice and receipt data is covered by the normal PostgreSQL backup. Restore the database and application version together when moving environments.

Migration `022-reimbursement-levels.sql` adds optional approval levels, head labels, L3 assignments and decisions, and the five inactive chart departments when their names do not already exist. Existing claims retain their original two-level route; their approvals and history are not rewritten. Apply the migration before starting the updated web and worker services. After L3 claims exist, rolling back to application versions that do not understand L3 is unsafe; retain the compatible web, worker and schema together.

Primary routes: `/admin/reimbursements`, `/api/studio/reimbursements`, `/api/studio/reimbursements/settings`, and the authenticated per-request document/action routes. Email links preserve the request through login and password reset.

Verification uses `tests/reimbursements.test.ts`, `scripts/studio/test-reimbursements.ts`, `scripts/studio/test-reimbursement-mail.ts` and `tests/browser/reimbursements.spec.ts` against an isolated verification database and local mail only. Never run fixture scripts against staging or production.
