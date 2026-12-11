CREATE TABLE studio_proposal_addons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 100),
  normalized_name text NOT NULL UNIQUE,
  category text NOT NULL DEFAULT '' CHECK (char_length(category) <= 80),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 1000),
  unit_label text NOT NULL DEFAULT 'unit' CHECK (char_length(unit_label) BETWEEN 1 AND 40),
  billing_period text NOT NULL DEFAULT 'monthly' CHECK (billing_period IN ('monthly','one_time','usage')),
  default_price numeric(12,2) CHECK (default_price BETWEEN 0 AND 10000000),
  is_active boolean NOT NULL DEFAULT true,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_by text REFERENCES "user"(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- Location availability/overrides live in config.addons. Each generated version
-- stores a fully resolved inputs.addons snapshot with its PDF; there are no
-- cascading updates to historical proposals when catalogue rates change.
