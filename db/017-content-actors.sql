-- Authentication accounts may be removed without rewriting content history.
-- This registry contains identity labels only; it never grants authentication,
-- a staff role, module access, or approval authority.
LOCK TABLE "user" IN SHARE ROW EXCLUSIVE MODE;

CREATE TABLE studio_actors (
  id text PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL
);
COMMENT ON TABLE studio_actors IS 'Historical content identities. Authentication and authorization always use the user table.';
INSERT INTO studio_actors(id,name,email) SELECT id,name,email FROM "user";

CREATE FUNCTION studio_sync_actor_identity() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  INSERT INTO studio_actors(id,name,email) VALUES(NEW.id,NEW.name,NEW.email)
  ON CONFLICT(id) DO UPDATE SET name=EXCLUDED.name,email=EXCLUDED.email;
  RETURN NEW;
END;
$$;
CREATE TRIGGER studio_user_actor_identity
AFTER INSERT OR UPDATE OF name,email ON "user"
FOR EACH ROW EXECUTE FUNCTION studio_sync_actor_identity();

ALTER TABLE studio_proposals
  DROP CONSTRAINT studio_proposals_created_by_fkey,
  ADD CONSTRAINT studio_proposals_created_by_fkey FOREIGN KEY(created_by) REFERENCES studio_actors(id);
ALTER TABLE studio_proposal_versions
  DROP CONSTRAINT studio_proposal_versions_generated_by_fkey,
  ADD CONSTRAINT studio_proposal_versions_generated_by_fkey FOREIGN KEY(generated_by) REFERENCES studio_actors(id),
  DROP CONSTRAINT studio_proposal_versions_decided_by_fkey,
  ADD CONSTRAINT studio_proposal_versions_decided_by_fkey FOREIGN KEY(decided_by) REFERENCES studio_actors(id);
ALTER TABLE studio_proposal_events
  DROP CONSTRAINT studio_proposal_events_actor_id_fkey,
  ADD CONSTRAINT studio_proposal_events_actor_id_fkey FOREIGN KEY(actor_id) REFERENCES studio_actors(id);
ALTER TABLE studio_proposal_comments
  DROP CONSTRAINT studio_proposal_comments_author_id_fkey,
  ADD CONSTRAINT studio_proposal_comments_author_id_fkey FOREIGN KEY(author_id) REFERENCES studio_actors(id);

-- Keep original ownership and editorial attribution, including imported logos.
-- Operational references (module heads, notification recipients and settings)
-- intentionally continue to require real authentication accounts.
ALTER TABLE studio_entries
  DROP CONSTRAINT studio_entries_owner_id_fkey,
  ADD CONSTRAINT studio_entries_owner_id_fkey FOREIGN KEY(owner_id) REFERENCES studio_actors(id);
ALTER TABLE studio_media
  DROP CONSTRAINT studio_media_owner_id_fkey,
  ADD CONSTRAINT studio_media_owner_id_fkey FOREIGN KEY(owner_id) REFERENCES studio_actors(id);
ALTER TABLE studio_revisions
  DROP CONSTRAINT studio_revisions_actor_id_fkey,
  ADD CONSTRAINT studio_revisions_actor_id_fkey FOREIGN KEY(actor_id) REFERENCES studio_actors(id);
ALTER TABLE studio_audit
  DROP CONSTRAINT studio_audit_actor_id_fkey,
  ADD CONSTRAINT studio_audit_actor_id_fkey FOREIGN KEY(actor_id) REFERENCES studio_actors(id);
