-- Preserve existing editorial access. New staff receive no modules by default.
ALTER TABLE "user" ADD COLUMN modules text[] NOT NULL DEFAULT '{}';
UPDATE "user" SET modules=ARRAY['content'] WHERE role='member';
-- The earliest active administrator is the existing installation owner.
-- Other administrators retain their role. Fresh installations bootstrap in setup.ts.
UPDATE "user" SET role='super_admin' WHERE id=(
  SELECT id FROM "user" WHERE role='admin' AND disabled=false ORDER BY "createdAt",id LIMIT 1
);
ALTER TABLE "user" ADD CONSTRAINT user_modules_valid CHECK (modules <@ ARRAY['content','proposals','enquiries']::text[]);
-- Retired roles remain invalid at the authentication boundary; do not resurrect them.
DELETE FROM "session";
