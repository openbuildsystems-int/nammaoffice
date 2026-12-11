-- Apply the supported transport constraint to already-installed databases too.
-- Existing delivery metadata stays intact; incompatible records require review.
ALTER TABLE studio_proposal_notifications
  DROP CONSTRAINT IF EXISTS studio_proposal_notifications_delivery_provider_check;
ALTER TABLE studio_proposal_notifications
  ADD CONSTRAINT studio_proposal_notifications_delivery_provider_check
  CHECK (delivery_provider IN ('local', 'resend'));
