-- Replace the former all-content grant with independent section grants.
-- Existing editorial access is preserved; all new assignments are explicit.
ALTER TABLE "user" DROP CONSTRAINT user_modules_valid;

DELETE FROM "session" WHERE "userId" IN (
  SELECT id FROM "user" WHERE role='member' AND 'content'=ANY(modules)
);

UPDATE "user" SET modules=(
  SELECT array_agg(DISTINCT grant_name ORDER BY grant_name)
  FROM unnest(array_remove(modules,'content') || ARRAY[
    'blogs','news','case_studies','logos','testimonials','promotions','locations','media'
  ]::text[]) AS grant_name
), "updatedAt"=now()
WHERE 'content'=ANY(modules);

ALTER TABLE "user" ADD CONSTRAINT user_modules_valid CHECK (
  modules <@ ARRAY['blogs','news','case_studies','logos','testimonials','promotions','locations','media','proposals','enquiries']::text[]
);
