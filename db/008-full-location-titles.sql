-- The first location import cut SEO titles at 70 characters, which clipped one
-- title to "... | NammaOffic". Publish the full title as a new revision, but only
-- where the clipped title is still untouched; staff edits are left alone.
DO $$
DECLARE
  clipped text := 'Coworking Space at Balaji Towers, Ramakrishna Road, Salem | NammaOffic';
  restored text := 'Coworking Space at Balaji Towers, Ramakrishna Road, Salem | NammaOffice';
  e record;
  rev uuid;
BEGIN
  FOR e IN SELECT s.id, r.data FROM studio_entries s JOIN studio_revisions r ON r.id = s.published_revision
           WHERE s.kind = 'location' AND r.data->>'seoTitle' = clipped LOOP
    rev := gen_random_uuid();
    INSERT INTO studio_revisions(id, entry_id, data, actor_id, reason)
      VALUES (rev, e.id, jsonb_set(e.data, '{seoTitle}', to_jsonb(restored)), NULL, 'Published');
    UPDATE studio_entries SET published_revision = rev, last_published_at = now(), version = version + 1, updated_at = now() WHERE id = e.id;
    INSERT INTO studio_audit(actor_id, action, entity_id, detail)
      VALUES (NULL, 'entry.publish', e.id::text, jsonb_build_object('kind', 'location', 'reason', 'Restored the full SEO title'));
  END LOOP;
  UPDATE studio_entries SET draft = jsonb_set(draft, '{seoTitle}', to_jsonb(restored)) WHERE kind = 'location' AND draft->>'seoTitle' = clipped;
END $$;
