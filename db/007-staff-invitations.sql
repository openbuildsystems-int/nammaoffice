-- Staff invitations: an account shows as Invited until its owner first sets a
-- password from their link or signs in. Existing staff who have already used
-- the Studio are treated as active.
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "activatedAt" timestamptz;
UPDATE "user" u SET "activatedAt"=COALESCE(u."updatedAt",u."createdAt") WHERE u."activatedAt" IS NULL AND (
  u.role='admin'
  OR EXISTS (SELECT 1 FROM "session" s WHERE s."userId"=u.id)
  OR EXISTS (SELECT 1 FROM account a WHERE a."userId"=u.id AND a."providerId"<>'credential')
  OR EXISTS (SELECT 1 FROM studio_audit x WHERE x.actor_id=u.id)
  OR EXISTS (SELECT 1 FROM studio_entries e WHERE e.owner_id=u.id)
);
-- Password and invitation links never work for disabled accounts.
DELETE FROM verification WHERE identifier LIKE 'reset-password:%' AND value IN (SELECT id FROM "user" WHERE disabled);
