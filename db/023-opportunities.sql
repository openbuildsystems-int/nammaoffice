ALTER TABLE studio_entries DROP CONSTRAINT studio_entries_kind_check;
ALTER TABLE studio_entries ADD CONSTRAINT studio_entries_kind_check
  CHECK (kind IN ('logo','blog','news','case-study','testimonial','promotion','location','opportunity'));

-- Preserve existing grants, including deployments that enabled explicit
-- Reimbursements/AI Review access before rolling out Opportunities.
ALTER TABLE "user" DROP CONSTRAINT user_modules_valid;
ALTER TABLE "user" ADD CONSTRAINT user_modules_valid CHECK (
  modules <@ ARRAY['blogs','news','case_studies','logos','testimonials','promotions','locations','media','proposals','enquiries','opportunities','reimbursements','ai_review']::text[]
);

-- Immutable PDFs belong to one profile. Public downloads resolve the current
-- published revision, so drafts and replaced/archived resumes remain private.
CREATE TABLE studio_opportunity_resumes (
  id uuid PRIMARY KEY,
  entry_id uuid NOT NULL REFERENCES studio_entries(id) ON DELETE RESTRICT,
  filename text NOT NULL,
  content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 5242880),
  sha256 text NOT NULL,
  uploaded_by text REFERENCES "user"(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX studio_opportunity_resumes_entry ON studio_opportunity_resumes(entry_id);
