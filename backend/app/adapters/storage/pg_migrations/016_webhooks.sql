-- Incoming webhooks (spec 060). Global like api_keys: a delivery finds its webhook by the
-- secret's hash before its workspace is known, so a policy here would hide every row.
CREATE TABLE webhooks (
    id text PRIMARY KEY,
    token_hash text NOT NULL UNIQUE,
    workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    name text NOT NULL,
    kind text NOT NULL CHECK (kind IN ('people')),
    paused boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL,
    created_by text REFERENCES users (id) ON DELETE SET NULL
);
CREATE INDEX webhooks_workspace ON webhooks (workspace_id, created_at);

GRANT SELECT, INSERT, UPDATE, DELETE ON webhooks TO tiko_app, tiko_jobs;

-- What each delivery did; bodies are never stored.
CREATE TABLE webhook_deliveries (
    workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    webhook_id text NOT NULL REFERENCES webhooks (id) ON DELETE CASCADE,
    id bigint GENERATED ALWAYS AS IDENTITY,
    at timestamptz NOT NULL,
    code integer NOT NULL,
    summary jsonb NOT NULL,
    PRIMARY KEY (workspace_id, id)
);
CREATE INDEX webhook_deliveries_hook ON webhook_deliveries (webhook_id, id DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON webhook_deliveries TO tiko_app, tiko_jobs;
ALTER TABLE webhook_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_deliveries FORCE ROW LEVEL SECURITY;
CREATE POLICY app_rows ON webhook_deliveries TO tiko_app
    USING (workspace_id = nullif(current_setting('app.workspace_id', true), ''))
    WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), ''));
CREATE POLICY jobs_rows ON webhook_deliveries TO tiko_jobs USING (true) WITH CHECK (true);

-- A person a webhook sent: the sender's stable id and the webhook that owns name and teams.
-- A removed webhook leaves its people hand-kept.
ALTER TABLE planning_people ADD COLUMN key text;
ALTER TABLE planning_people ADD COLUMN hook_id text REFERENCES webhooks (id) ON DELETE SET NULL;
CREATE UNIQUE INDEX planning_people_key ON planning_people (workspace_id, key)
    WHERE key IS NOT NULL;
