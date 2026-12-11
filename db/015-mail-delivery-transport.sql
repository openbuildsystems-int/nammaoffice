-- Preserve the exact transport/window of a notification's first attempt. An
-- uncertain send must not move to a different provider or start a fresh window.
ALTER TABLE studio_proposal_notifications
  ADD COLUMN delivery_provider text CHECK(delivery_provider IN ('local','resend')),
  ADD COLUMN delivery_transport text CHECK(delivery_transport IS NULL OR length(delivery_transport)=64),
  ADD COLUMN retry_until timestamptz,
  ADD COLUMN retry_blocked boolean NOT NULL DEFAULT false;
-- Historical attempts deliberately remain unbound. If still pending/failed,
-- the worker requires an operator to check their previous delivery first.
