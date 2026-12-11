-- Private reimbursement records. No existing users, grants or business data change.
CREATE TABLE studio_reimbursement_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  revision integer NOT NULL DEFAULT 1 CHECK(revision > 0),
  finance_ids text[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by text REFERENCES "user"(id)
);
INSERT INTO studio_reimbursement_settings(singleton) VALUES(true);
CREATE TABLE studio_reimbursement_departments (
  id uuid PRIMARY KEY, name text NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
  active boolean NOT NULL DEFAULT true,
  reviewer_ids text[] NOT NULL DEFAULT '{}', second_ids text[] NOT NULL DEFAULT '{}'
);
CREATE UNIQUE INDEX studio_reimbursement_department_name ON studio_reimbursement_departments(lower(name));
CREATE SEQUENCE studio_reimbursement_reference;
CREATE TABLE studio_reimbursements (
  id uuid PRIMARY KEY,
  ref_no text NOT NULL UNIQUE DEFAULT ('REIM-' || nextval('studio_reimbursement_reference')::text),
  created_by text NOT NULL REFERENCES "user"(id), creator_name text NOT NULL,
  name text NOT NULL, description text NOT NULL, invoice_number text NOT NULL, invoice_key text NOT NULL,
  invoice_date date NOT NULL, amount_paise bigint NOT NULL CHECK(amount_paise BETWEEN 1 AND 999999999999),
  department_id uuid NOT NULL REFERENCES studio_reimbursement_departments(id), department_name text NOT NULL,
  status text NOT NULL CHECK(status IN ('draft','pending_department','pending_second','ready_for_payment','rejected','paid','withdrawn')),
  revision integer NOT NULL DEFAULT 1 CHECK(revision > 0),
  reviewer_ids text[] NOT NULL DEFAULT '{}', second_ids text[] NOT NULL DEFAULT '{}', finance_ids text[] NOT NULL DEFAULT '{}',
  department_approved_by text REFERENCES "user"(id), department_approved_at timestamptz,
  second_approved_by text REFERENCES "user"(id), second_approved_at timestamptz,
  invoice_file_id uuid NOT NULL, receipt_file_id uuid,
  payment_reference text, payment_date date, paid_by text REFERENCES "user"(id), paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK(department_approved_by IS NULL OR department_approved_by <> created_by),
  CHECK(second_approved_by IS NULL OR (second_approved_by <> created_by AND second_approved_by <> department_approved_by)),
  CHECK(paid_by IS NULL OR paid_by <> created_by),
  CHECK(status NOT IN ('pending_second','ready_for_payment','paid') OR department_approved_by IS NOT NULL),
  CHECK(status NOT IN ('ready_for_payment','paid') OR second_approved_by IS NOT NULL),
  CHECK((status='paid') = (receipt_file_id IS NOT NULL AND payment_reference IS NOT NULL AND payment_date IS NOT NULL AND paid_by IS NOT NULL AND paid_at IS NOT NULL))
);
CREATE UNIQUE INDEX studio_reimbursement_invoice_unique ON studio_reimbursements(created_by,invoice_key,invoice_date) WHERE status <> 'withdrawn';
CREATE INDEX studio_reimbursement_owner ON studio_reimbursements(created_by,updated_at DESC);
CREATE INDEX studio_reimbursement_status ON studio_reimbursements(status,updated_at DESC);
CREATE TABLE studio_reimbursement_files (
  id uuid PRIMARY KEY, reimbursement_id uuid NOT NULL REFERENCES studio_reimbursements(id) DEFERRABLE INITIALLY DEFERRED,
  kind text NOT NULL CHECK(kind IN ('invoice','receipt')), filename text NOT NULL,
  mime_type text NOT NULL CHECK(mime_type IN ('application/pdf','image/png','image/jpeg','image/webp')),
  data bytea NOT NULL CHECK(octet_length(data) BETWEEN 1 AND 10485760), sha256 text NOT NULL,
  uploaded_by text NOT NULL REFERENCES "user"(id), created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(reimbursement_id,id)
);
ALTER TABLE studio_reimbursements ADD CONSTRAINT reimbursement_invoice_owner FOREIGN KEY(id,invoice_file_id) REFERENCES studio_reimbursement_files(reimbursement_id,id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE studio_reimbursements ADD CONSTRAINT reimbursement_receipt_owner FOREIGN KEY(id,receipt_file_id) REFERENCES studio_reimbursement_files(reimbursement_id,id) DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE studio_reimbursement_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), reimbursement_id uuid NOT NULL REFERENCES studio_reimbursements(id),
  request_id uuid NOT NULL UNIQUE, fingerprint text NOT NULL,
  revision integer NOT NULL, kind text NOT NULL, note text NOT NULL DEFAULT '',
  actor_id text NOT NULL REFERENCES "user"(id), actor_name text NOT NULL,
  snapshot jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX studio_reimbursement_events_record ON studio_reimbursement_events(reimbursement_id,created_at);
CREATE TABLE studio_reimbursement_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_key text NOT NULL UNIQUE,
  reimbursement_id uuid NOT NULL REFERENCES studio_reimbursements(id), event_id uuid NOT NULL REFERENCES studio_reimbursement_events(id),
  revision integer NOT NULL, required_status text,
  recipient_user_id text NOT NULL REFERENCES "user"(id), email text NOT NULL, payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','sending','sent','failed','cancelled')),
  attempts integer NOT NULL DEFAULT 0, next_attempt_at timestamptz NOT NULL DEFAULT now(),
  first_attempt_at timestamptz, lease_until timestamptz, lease_token uuid,
  provider_id text, last_error text, created_at timestamptz NOT NULL DEFAULT now(), sent_at timestamptz,
  delivery_provider text CHECK(delivery_provider IN ('local','resend')),
  delivery_transport text, retry_until timestamptz, retry_blocked boolean NOT NULL DEFAULT false
);
CREATE INDEX studio_reimbursement_notifications_pending ON studio_reimbursement_notifications(next_attempt_at) WHERE status IN ('queued','sending');
CREATE INDEX studio_reimbursement_notifications_record ON studio_reimbursement_notifications(reimbursement_id,revision);
