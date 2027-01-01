-- What a person changed in the widgets of My day (spec 071). Per workspace: what is switched off
-- names projects of that workspace's trackers.
CREATE TABLE person_day (
    workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    widgets jsonb NOT NULL,
    PRIMARY KEY (workspace_id, user_id)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON person_day TO tiko_app, tiko_jobs;
ALTER TABLE person_day ENABLE ROW LEVEL SECURITY;
ALTER TABLE person_day FORCE ROW LEVEL SECURITY;
CREATE POLICY app_rows ON person_day TO tiko_app
    USING (workspace_id = nullif(current_setting('app.workspace_id', true), ''))
    WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), ''));
CREATE POLICY jobs_rows ON person_day TO tiko_jobs USING (true) WITH CHECK (true);
