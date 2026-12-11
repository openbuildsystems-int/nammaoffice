-- Demo data is explicit and cannot be switched on by a public request body.
ALTER TABLE portal_companies ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE portal_mail ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
CREATE INDEX portal_mail_demo_inbox ON portal_mail(lower(email),created_at DESC) WHERE is_demo;
