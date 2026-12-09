-- "Plan to …" for lists without statuses (Dan, 2026-12-09): a custom list can switch it on and name the verb ("try", "eat").
-- Albums and Songs get theirs from code (shared CATEGORY_CONFIG); this is only the custom lists' setting.
ALTER TABLE custom_lists ADD COLUMN has_plan INTEGER NOT NULL DEFAULT 0;
ALTER TABLE custom_lists ADD COLUMN plan_verb TEXT NOT NULL DEFAULT 'try';
