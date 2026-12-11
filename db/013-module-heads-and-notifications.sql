CREATE TABLE studio_module_settings (
  module text PRIMARY KEY CHECK(module IN ('blogs','news','case_studies','logos','testimonials','promotions','locations','media','proposals','enquiries')),
  revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
  additional_emails text[] NOT NULL DEFAULT '{}',
  updated_by text REFERENCES "user"(id), updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO studio_module_settings(module) SELECT unnest(ARRAY['blogs','news','case_studies','logos','testimonials','promotions','locations','media','proposals','enquiries']);
CREATE TABLE studio_module_heads (
  module text NOT NULL REFERENCES studio_module_settings(module),
  user_id text NOT NULL REFERENCES "user"(id),
  PRIMARY KEY(module,user_id)
);
-- Preserve the existing reviewer pool without sending historical notifications.
INSERT INTO studio_module_heads(module,user_id)
SELECT 'proposals',id FROM "user" WHERE role IN ('admin','super_admin') AND NOT disabled AND "activatedAt" IS NOT NULL;

CREATE TABLE studio_proposal_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_key text NOT NULL UNIQUE,
  proposal_id uuid NOT NULL REFERENCES studio_proposals(id),
  version_id uuid NOT NULL REFERENCES studio_proposal_versions(id),
  event text NOT NULL CHECK(event IN ('submitted','approved','rejected')),
  recipient_user_id text REFERENCES "user"(id), email text NOT NULL,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','sending','sent','failed','cancelled')),
  attempts integer NOT NULL DEFAULT 0, next_attempt_at timestamptz NOT NULL DEFAULT now(),
  first_attempt_at timestamptz, lease_until timestamptz, lease_token uuid,
  provider_id text, last_error text, created_at timestamptz NOT NULL DEFAULT now(), sent_at timestamptz
);
CREATE INDEX studio_proposal_notifications_pending ON studio_proposal_notifications(next_attempt_at) WHERE status IN ('queued','sending');
CREATE INDEX studio_proposal_notifications_version ON studio_proposal_notifications(proposal_id,version_id);
