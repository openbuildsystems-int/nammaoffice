CREATE TABLE studio_proposal_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK(id), company jsonb NOT NULL DEFAULT '{}',
  terms jsonb NOT NULL DEFAULT '{}', amenities jsonb NOT NULL DEFAULT '[]',
  logo bytea, logo_mime text, revision integer NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE studio_proposal_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), key text UNIQUE NOT NULL, name text NOT NULL,
  config jsonb NOT NULL, map_image bytea, map_mime text, is_active boolean NOT NULL DEFAULT true,
  revision integer NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE studio_proposal_counters (year integer PRIMARY KEY, value integer NOT NULL CHECK(value>0));
CREATE TABLE studio_proposals (
  id uuid PRIMARY KEY, ref_no text UNIQUE NOT NULL,
  client_name text NOT NULL, location_id uuid NOT NULL REFERENCES studio_proposal_locations(id),
  status text NOT NULL CHECK(status IN ('pending_approval','approved','rejected','archived')),
  current_version integer NOT NULL CHECK(current_version>0), created_by text NOT NULL REFERENCES "user"(id),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), archived_at timestamptz
);
CREATE INDEX studio_proposals_owner ON studio_proposals(created_by,updated_at DESC);
CREATE TABLE studio_proposal_versions (
  id uuid PRIMARY KEY, proposal_id uuid NOT NULL REFERENCES studio_proposals(id), version integer NOT NULL,
  status text NOT NULL CHECK(status IN ('pending','approved','rejected','superseded')),
  inputs jsonb NOT NULL, snapshot jsonb NOT NULL, pdf_sha256 text NOT NULL, page_count integer NOT NULL,
  generated_by text NOT NULL REFERENCES "user"(id), generated_at timestamptz NOT NULL DEFAULT now(),
  decided_by text REFERENCES "user"(id), decided_at timestamptz, decision_note text,
  UNIQUE(proposal_id,version)
);
CREATE TABLE studio_proposal_files (
  version_id uuid NOT NULL REFERENCES studio_proposal_versions(id),
  kind text NOT NULL CHECK(kind IN ('preview','final')), content bytea NOT NULL,
  PRIMARY KEY(version_id,kind)
);
CREATE TABLE studio_proposal_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  proposal_id uuid NOT NULL REFERENCES studio_proposals(id), version_id uuid REFERENCES studio_proposal_versions(id),
  actor_id text NOT NULL REFERENCES "user"(id), actor_email text NOT NULL,
  action text NOT NULL, detail jsonb NOT NULL DEFAULT '{}', at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX studio_proposal_events_proposal ON studio_proposal_events(proposal_id,id DESC);
