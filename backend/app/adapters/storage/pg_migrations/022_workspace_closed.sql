-- A closed workspace is gone for everyone; its owner can take it back for 48 hours, then it is
-- erased by the cascade from its row.
ALTER TABLE workspaces ADD COLUMN closed_at timestamptz;
CREATE INDEX workspaces_closed ON workspaces (owner_id, closed_at) WHERE closed_at IS NOT NULL;

-- Without these the cascade reads whole tables, some of them once for every picture or webhook.
CREATE INDEX api_keys_workspace ON api_keys (workspace_id);
CREATE INDEX board_index_workspace ON board_index (workspace_id);
CREATE INDEX vote_rounds_workspace ON vote_rounds (workspace_id);
CREATE INDEX vote_people_workspace ON vote_people (workspace_id);
CREATE INDEX vote_ballots_workspace ON vote_ballots (workspace_id);
CREATE INDEX board_files_file ON board_files (file_id);
CREATE INDEX stickers_file ON stickers (file_id);
CREATE INDEX planning_people_hook ON planning_people (hook_id) WHERE hook_id IS NOT NULL;
