ALTER TABLE studio_entries DROP CONSTRAINT IF EXISTS studio_entries_kind_check;
ALTER TABLE studio_entries ADD CONSTRAINT studio_entries_kind_check
  CHECK (kind IN ('logo','blog','news','case-study','testimonial','promotion','location'));

-- Publication times describe public changes, never private draft saves.
ALTER TABLE studio_entries ADD COLUMN first_published_at timestamptz;
ALTER TABLE studio_entries ADD COLUMN last_published_at timestamptz;
UPDATE studio_entries e SET
  first_published_at = COALESCE((SELECT min(a.created_at) FROM studio_audit a WHERE a.entity_id=e.id::text AND a.action='entry.publish'), r.created_at),
  last_published_at = COALESCE((SELECT max(a.created_at) FROM studio_audit a WHERE a.entity_id=e.id::text AND a.action='entry.publish'), r.created_at)
FROM studio_revisions r WHERE r.id=e.published_revision;
