-- Priority, Size and Team become ordinary fields (spec 061): archivable, counted like any other.
UPDATE planning_fields SET standard = false;
