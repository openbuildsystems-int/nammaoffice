# Proposal approvals and discussion

## Configure reviewers

An admin or super admin can open **Team & access → Module heads & notifications**, choose **Proposal generator**, and assign existing staff accounts. The same controls appear under **Proposal generator → Settings → Review & notifications**.

Reviewers must have an active account and Proposal generator access. Invite the person and grant that module first if they do not appear in the list. Assign as many heads as needed. Any one eligible head can make the decision; the first decision completes that version's review.

Admins and super admins can approve or reject proposals they created or whose current version they generated, even without a module-head assignment. They must still open the pending draft and explicitly confirm the decision. An unrelated administrator needs a head assignment to review someone else’s work.

Employees cannot approve or reject a proposal they created or generated, even when they are module heads. Assign another active reviewer for employee submissions. You may leave the configured heads empty when only administrators will create and review their own proposals.

Additional notification emails receive a copy when a proposal is submitted. These addresses do not grant account access or approval rights. To let someone approve, give their account Proposal generator access and assign it as a module head.

Enter notification addresses as tags: press Enter, comma or semicolon, or paste several addresses separated by commas, semicolons or newlines. Duplicate addresses are combined and invalid addresses remain editable with an inline error. Remove a tag with its × button. Up to 20 additional addresses can be saved. Select **Save module heads** to apply both reviewer and email changes; any unfinished address is validated before saving.

## Generate and review

For admins and super admins, select **Generate draft**, inspect the document, then select **Approve** and confirm to unlock the final PDF. **Regenerate draft** creates another pending version that must be approved again. Generating or regenerating never approves automatically.

Employees select **Generate & send for approval** or **Regenerate & send for approval**. Another eligible reviewer must decide. If none is available, generation stops with instructions to configure one and keeps the entered details.

Every generated version queues notification emails to its eligible reviewers and additional notification addresses. Eligible reviewers are independent assigned heads plus any active admin or super admin who created the proposal or generated its current version. The detail page lists these reviewers. Regeneration supersedes the previous version and queues a new review notification.

The email opens the proposal inside the admin application. The reviewer must sign in with their own account. They can inspect the draft PDF, discuss the current version, and approve or reject it. Rejection requires a comment; an approval comment is optional. The creator and current version's generator receive the decision by email.

Ordinary staff can see only their own proposals. Assigned proposal heads can see proposals across the module and review other people’s work. Admins retain visibility across proposals and can decide on their own work; a head assignment is required to review an unrelated proposal. Only the owner or a global admin can regenerate or archive a proposal.

A clean PDF is available only for the approved current version. Regeneration requires a fresh approval; an old email or browser tab cannot approve or download a superseded version as the current document.

## Comments

Comments are plain text, limited to 2,000 characters, and attached to the exact version being discussed. New comments require the current version and cannot be posted to archived proposals. Existing comments and decision notes remain in the history when another version is generated. Rejection explanations also appear in the discussion.

Comment retries use a request identifier so a temporary connection problem does not post the same comment twice. Concurrent decisions and version changes are checked on the server; reload when the application reports that a newer version exists.

## Email delivery

Submission and decision notifications are queued in the same database transaction as the proposal change. Email delivery runs in the background, so temporary mail failures do not lose the proposal or its approval record. The detail screen shows queued, sent, failed and cancelled delivery counts for its current version.

Temporary failures retry automatically. An admin can retry eligible failed deliveries after fixing the mail configuration. Old ambiguous deliveries outside the safe retry window require an operator to inspect the mail service before another send. Notifications for superseded versions or no-longer-eligible recipients are cancelled before delivery.

The shared mail service uses Resend. Each attempted proposal notification stays bound to its original mail configuration with a 23-hour retry deadline. A changed configuration, uncertain delivery or expired deadline requires delivery review; manual retry cannot reset the window. See [Studio email delivery](./mail-delivery.md) for sender verification and private credential setup.

In local mail mode, messages stay in the private local outbox and are not sent to real recipients. Staging and production use Resend for actual delivery.

## Existing proposals

The migration assigns existing active admins and super admins as the initial proposal heads, preserves proposal/version states, and brings earlier decision notes into the discussion. It sends no historical emails. Review the assigned heads before employees submit proposals. A sole administrator can generate and explicitly approve their own proposals without adding another account.
