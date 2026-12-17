-- Keep the job row for application snapshots, ownership checks and audit history.
ALTER TABLE portal_jobs ADD COLUMN deleted_at timestamptz,
  ADD CONSTRAINT deleted_job_closed CHECK (deleted_at IS NULL OR status = 'closed');
