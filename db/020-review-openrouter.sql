-- Preserve existing OpenAI credentials and historical review attribution.
ALTER TABLE studio_review_settings
  ADD COLUMN provider text NOT NULL DEFAULT 'openai' CHECK (provider IN ('openai','openrouter')),
  ADD COLUMN encrypted_openrouter_key text;
ALTER TABLE studio_reviews
  ADD COLUMN provider text NOT NULL DEFAULT 'openai' CHECK (provider IN ('openai','openrouter'));
ALTER TABLE studio_review_runs
  ADD COLUMN provider text NOT NULL DEFAULT 'openai' CHECK (provider IN ('openai','openrouter'));
-- New submissions freeze the model before entering the queue. Backfill old pending records.
UPDATE studio_reviews SET model=(SELECT model FROM studio_review_settings WHERE id=true) WHERE model IS NULL;
