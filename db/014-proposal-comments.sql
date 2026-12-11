-- Discussions and decision notes belong to an exact proposal version.
ALTER TABLE studio_proposal_versions ADD CONSTRAINT studio_proposal_version_identity UNIQUE(id,proposal_id);

CREATE TABLE studio_proposal_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  proposal_id uuid NOT NULL REFERENCES studio_proposals(id),
  version_id uuid NOT NULL,
  author_id text NOT NULL REFERENCES "user"(id),
  author_name text NOT NULL,
  author_email text NOT NULL,
  body text NOT NULL CHECK(char_length(btrim(body)) BETWEEN 1 AND 2000),
  kind text NOT NULL CHECK(kind IN ('comment','approval','rejection')),
  request_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(version_id,proposal_id) REFERENCES studio_proposal_versions(id,proposal_id),
  UNIQUE(proposal_id,author_id,request_id)
);
CREATE INDEX studio_proposal_comments_thread ON studio_proposal_comments(proposal_id,created_at,id);

-- Keep earlier approval/rejection explanations visible in the discussion.
INSERT INTO studio_proposal_comments(proposal_id,version_id,author_id,author_name,author_email,body,kind,created_at)
SELECT e.proposal_id,e.version_id,e.actor_id,u.name,e.actor_email,e.detail->>'note',
  CASE WHEN e.action='approved' THEN 'approval' ELSE 'rejection' END,e.at
FROM studio_proposal_events e
JOIN "user" u ON u.id=e.actor_id
JOIN studio_proposal_versions v ON v.id=e.version_id AND v.proposal_id=e.proposal_id
WHERE e.action IN ('approved','rejected') AND char_length(btrim(COALESCE(e.detail->>'note',''))) BETWEEN 1 AND 2000;
