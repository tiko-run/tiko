-- A field's type and a list field's options (spec 061); older fields are text.
ALTER TABLE planning_fields ADD COLUMN type text NOT NULL DEFAULT 'text';
ALTER TABLE planning_fields ADD COLUMN options jsonb NOT NULL DEFAULT '[]'::jsonb;
