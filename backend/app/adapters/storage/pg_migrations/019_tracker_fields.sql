-- A field read from a tracker (spec 061): its task source, that source's site host and the
-- tracker's own field id.
ALTER TABLE planning_fields ADD COLUMN kind text NOT NULL DEFAULT 'own';
ALTER TABLE planning_fields ADD COLUMN source text;
ALTER TABLE planning_fields ADD COLUMN site text;
ALTER TABLE planning_fields ADD COLUMN tracker_field text;
