-- Super admins control access. Existing explicit grants are preserved;
-- an admin role no longer implies module access. No automatic grants are added.
ALTER TABLE "user" DROP CONSTRAINT user_modules_valid;
ALTER TABLE "user" ADD CONSTRAINT user_modules_valid CHECK (
  modules <@ ARRAY['blogs','news','case_studies','logos','testimonials','promotions','locations','media','proposals','enquiries','opportunities','reimbursements','ai_review']::text[]
);

-- Apply the changed policy immediately to previously authenticated non-owners.
DELETE FROM "session" WHERE "userId" IN (SELECT id FROM "user" WHERE role <> 'super_admin');
