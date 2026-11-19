ALTER TABLE assistant_actions
  ADD COLUMN evidence_refs jsonb NOT NULL DEFAULT '[]'::jsonb;
