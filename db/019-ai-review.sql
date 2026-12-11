CREATE TABLE studio_review_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  revision integer NOT NULL DEFAULT 1,
  enabled boolean NOT NULL DEFAULT false,
  model text NOT NULL DEFAULT 'gpt-4.1',
  encrypted_key text,
  daily_limit integer NOT NULL DEFAULT 40 CHECK (daily_limit BETWEEN 1 AND 500),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO studio_review_settings(id) VALUES(true);
CREATE TABLE studio_review_profiles (
  id uuid PRIMARY KEY,
  revision integer NOT NULL DEFAULT 1,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('agreement','proposal','other')),
  active boolean NOT NULL DEFAULT true,
  checks jsonb NOT NULL,
  instructions text NOT NULL DEFAULT '',
  reference_text text NOT NULL DEFAULT '',
  required_sections text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX studio_review_profile_name ON studio_review_profiles(lower(name));
INSERT INTO studio_review_profiles(id,name,kind,checks) VALUES
 ('9fb427a1-5743-4570-9805-98d0dfedade1','Agreement review','agreement','["spelling","grammar","consistency","numbers","dates","required_sections","reference_facts"]'),
 ('9fb427a1-5743-4570-9805-98d0dfedade2','Proposal review','proposal','["spelling","grammar","consistency","numbers","dates","required_sections","reference_facts"]');
CREATE TABLE studio_reviews (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL REFERENCES "user"(id),
  request_id uuid NOT NULL,
  fingerprint text NOT NULL,
  title text NOT NULL,
  profile jsonb NOT NULL,
  expected_facts text NOT NULL DEFAULT '',
  shared_ids text[] NOT NULL DEFAULT '{}',
  filename text NOT NULL,
  mime text NOT NULL,
  file_data bytea NOT NULL,
  file_hash text NOT NULL,
  document_text text NOT NULL DEFAULT '',
  page_count integer,
  upload_warnings jsonb NOT NULL DEFAULT '[]',
  status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','processing','completed','failed','cancelled')),
  revision integer NOT NULL DEFAULT 1,
  attempts integer NOT NULL DEFAULT 0,
  lease_token uuid,
  started_at timestamptz,
  finished_at timestamptz,
  model text,
  provider_response_id text,
  token_usage jsonb,
  result jsonb,
  failure text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(owner_id,request_id)
);
CREATE INDEX studio_reviews_owner ON studio_reviews(owner_id,created_at DESC);
CREATE INDEX studio_reviews_queue ON studio_reviews(created_at) WHERE status='queued';
CREATE INDEX studio_reviews_shared ON studio_reviews USING gin(shared_ids);
CREATE TABLE studio_review_events (
  id uuid PRIMARY KEY,
  review_id uuid NOT NULL REFERENCES studio_reviews(id),
  actor_id text NOT NULL REFERENCES "user"(id),
  request_id uuid NOT NULL,
  fingerprint text NOT NULL,
  action text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(review_id,actor_id,request_id)
);
CREATE INDEX studio_review_events_review ON studio_review_events(review_id,created_at);
CREATE TABLE studio_review_runs (
  id uuid PRIMARY KEY,
  review_id uuid NOT NULL REFERENCES studio_reviews(id),
  model text NOT NULL,
  status text NOT NULL CHECK(status IN ('processing','completed','failed','cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  failure text,
  provider_response_id text,
  token_usage jsonb
);
CREATE INDEX studio_review_runs_date ON studio_review_runs(created_at);
