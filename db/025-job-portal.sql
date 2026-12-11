-- Public accounts use a separate authentication realm. They never become staff.
CREATE TABLE portal_user (
  id text PRIMARY KEY, name text NOT NULL, email text NOT NULL UNIQUE,
  "emailVerified" boolean NOT NULL DEFAULT false, image text,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
  disabled boolean NOT NULL DEFAULT false, last_login_at timestamptz
);
CREATE UNIQUE INDEX portal_user_email_lower ON portal_user(lower(email));
CREATE TABLE portal_session (
  id text PRIMARY KEY, "expiresAt" timestamptz NOT NULL, token text NOT NULL UNIQUE,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "ipAddress" text, "userAgent" text, "userId" text NOT NULL REFERENCES portal_user(id) ON DELETE CASCADE
);
CREATE INDEX portal_session_user ON portal_session("userId");
CREATE TABLE portal_account (
  id text PRIMARY KEY, "accountId" text NOT NULL, "providerId" text NOT NULL,
  "userId" text NOT NULL REFERENCES portal_user(id) ON DELETE CASCADE,
  "accessToken" text, "refreshToken" text, "idToken" text,
  "accessTokenExpiresAt" timestamptz, "refreshTokenExpiresAt" timestamptz, scope text, password text,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX portal_account_user ON portal_account("userId");
CREATE TABLE portal_verification (
  id text PRIMARY KEY, identifier text NOT NULL, value text NOT NULL, "expiresAt" timestamptz NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX portal_verification_identifier ON portal_verification(identifier);
CREATE TABLE portal_rate_limit (id text PRIMARY KEY, key text NOT NULL UNIQUE, count integer NOT NULL, "lastRequest" bigint NOT NULL);

CREATE TABLE portal_resumes (
  id uuid PRIMARY KEY, owner_id text NOT NULL REFERENCES portal_user(id), filename text NOT NULL,
  content bytea NOT NULL CHECK(octet_length(content) BETWEEN 1 AND 5242880), sha256 text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(id,owner_id)
);
CREATE TABLE portal_profiles (
  user_id text PRIMARY KEY REFERENCES portal_user(id), data jsonb NOT NULL DEFAULT '{}',
  resume_id uuid, revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(resume_id,user_id) REFERENCES portal_resumes(id,owner_id)
);
CREATE TABLE portal_companies (
  id uuid PRIMARY KEY, name text NOT NULL, data jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','suspended')),
  review_note text NOT NULL DEFAULT '', revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
  created_by text REFERENCES portal_user(id), staff_created_by text REFERENCES "user"(id),
  reviewed_by text REFERENCES "user"(id), reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK(num_nonnulls(created_by,staff_created_by)=1)
);
CREATE TABLE portal_memberships (
  company_id uuid NOT NULL REFERENCES portal_companies(id), user_id text NOT NULL REFERENCES portal_user(id),
  role text NOT NULL CHECK(role IN ('owner','recruiter')), active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(company_id,user_id)
);
CREATE INDEX portal_memberships_user ON portal_memberships(user_id);
CREATE TABLE portal_company_invites (
  id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES portal_companies(id), email text NOT NULL,
  role text NOT NULL CHECK(role IN ('owner','recruiter')), token_hash text NOT NULL UNIQUE,
  created_by text REFERENCES portal_user(id), staff_created_by text REFERENCES "user"(id),
  expires_at timestamptz NOT NULL, accepted_at timestamptz, revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), CHECK(num_nonnulls(created_by,staff_created_by)=1)
);
CREATE TABLE portal_jobs (
  id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES portal_companies(id), slug text NOT NULL UNIQUE,
  draft jsonb NOT NULL, published jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','closed')),
  revision integer NOT NULL DEFAULT 1 CHECK(revision>0), published_revision integer,
  created_by text REFERENCES portal_user(id), staff_created_by text REFERENCES "user"(id),
  published_at timestamptz, closes_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK(num_nonnulls(created_by,staff_created_by)=1),
  CHECK(status<>'published' OR published IS NOT NULL)
);
CREATE INDEX portal_jobs_company ON portal_jobs(company_id,created_at DESC);
CREATE INDEX portal_jobs_public ON portal_jobs(published_at DESC) WHERE status='published';
CREATE TABLE portal_applications (
  id uuid PRIMARY KEY, job_id uuid NOT NULL REFERENCES portal_jobs(id), applicant_id text NOT NULL REFERENCES portal_user(id),
  profile_snapshot jsonb NOT NULL, job_snapshot jsonb NOT NULL, resume_id uuid NOT NULL,
  cover_note text NOT NULL DEFAULT '', consent_version text NOT NULL,
  status text NOT NULL DEFAULT 'submitted' CHECK(status IN ('submitted','reviewing','shortlisted','interview','offered','hired','rejected','withdrawn')),
  revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
  submitted_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(job_id,applicant_id), FOREIGN KEY(resume_id,applicant_id) REFERENCES portal_resumes(id,owner_id)
);
CREATE INDEX portal_applications_job ON portal_applications(job_id,submitted_at DESC);
CREATE INDEX portal_applications_user ON portal_applications(applicant_id,submitted_at DESC);
CREATE TABLE portal_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, kind text NOT NULL,
  user_id text REFERENCES portal_user(id), staff_id text REFERENCES "user"(id),
  company_id uuid REFERENCES portal_companies(id), job_id uuid REFERENCES portal_jobs(id),
  application_id uuid REFERENCES portal_applications(id), detail jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX portal_events_metrics ON portal_events(kind,created_at,user_id);
CREATE INDEX portal_events_application ON portal_events(application_id,created_at);
CREATE TABLE portal_mail (
  id uuid PRIMARY KEY, dedupe_key text NOT NULL UNIQUE, email text NOT NULL,
  user_id text REFERENCES portal_user(id), staff_id text REFERENCES "user"(id),
  company_id uuid REFERENCES portal_companies(id), kind text NOT NULL,
  subject text NOT NULL, message text NOT NULL, url text NOT NULL,
  expires_at timestamptz NOT NULL, attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(), lease_id uuid, lease_until timestamptz,
  sent_at timestamptz, cancelled_at timestamptz, last_error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX portal_mail_pending ON portal_mail(next_attempt_at) WHERE sent_at IS NULL AND cancelled_at IS NULL;
