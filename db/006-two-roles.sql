-- Two staff roles: administrators manage the team, members publish directly.
-- There is no review step, so submissions awaiting review return to draft.
UPDATE "user" SET role='member' WHERE role IN ('editor','author');
ALTER TABLE "user" ALTER COLUMN role SET DEFAULT 'member';
UPDATE studio_entries SET workflow='draft',updated_at=now() WHERE workflow='review';
ALTER TABLE studio_entries DROP CONSTRAINT IF EXISTS studio_entries_workflow_check;
ALTER TABLE studio_entries ADD CONSTRAINT studio_entries_workflow_check CHECK (workflow IN ('draft','scheduled','published','archived'));
