-- tiko's own tasks. Everything that writes one first locks the counter of its workspace: numbers
-- and changes then become visible in their order, and two changes cannot close a ring of parents.
CREATE TABLE own_task_counters (
    workspace_id text PRIMARY KEY REFERENCES workspaces (id) ON DELETE CASCADE,
    last_number integer NOT NULL DEFAULT 0,
    last_change bigint NOT NULL DEFAULT 0
);

CREATE TABLE own_tasks (
    workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    id text NOT NULL,
    -- Shown to people as TIKO-<number>; given once and never again.
    number integer NOT NULL,
    title text NOT NULL,
    description text NOT NULL DEFAULT '',
    description_version integer NOT NULL DEFAULT 1,
    status text NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'doing', 'done')),
    priority text CHECK (priority IN ('high', 'medium', 'low')),
    start_on date,
    due_on date,
    assignee_id text REFERENCES users (id) ON DELETE SET NULL,
    parent_id text,
    author_id text REFERENCES users (id) ON DELETE SET NULL,
    change bigint NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    done_at timestamptz,
    PRIMARY KEY (workspace_id, id),
    UNIQUE (workspace_id, number),
    CHECK (start_on <= due_on),
    FOREIGN KEY (workspace_id, parent_id) REFERENCES own_tasks (workspace_id, id)
        ON DELETE SET NULL (parent_id)
);
CREATE INDEX own_tasks_change ON own_tasks (workspace_id, change DESC);
CREATE INDEX own_tasks_parent ON own_tasks (workspace_id, parent_id) WHERE parent_id IS NOT NULL;
-- For My day, and for the cascade from a deleted account.
CREATE INDEX own_tasks_assignee ON own_tasks (assignee_id) WHERE assignee_id IS NOT NULL;
CREATE INDEX own_tasks_author ON own_tasks (author_id) WHERE author_id IS NOT NULL;

GRANT SELECT, INSERT, UPDATE, DELETE ON own_tasks, own_task_counters TO tiko_app, tiko_jobs;
ALTER TABLE own_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE own_tasks FORCE ROW LEVEL SECURITY;
CREATE POLICY app_rows ON own_tasks TO tiko_app
    USING (workspace_id = nullif(current_setting('app.workspace_id', true), ''))
    WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), ''));
CREATE POLICY jobs_rows ON own_tasks TO tiko_jobs USING (true) WITH CHECK (true);
ALTER TABLE own_task_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE own_task_counters FORCE ROW LEVEL SECURITY;
CREATE POLICY app_rows ON own_task_counters TO tiko_app
    USING (workspace_id = nullif(current_setting('app.workspace_id', true), ''))
    WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), ''));
CREATE POLICY jobs_rows ON own_task_counters TO tiko_jobs USING (true) WITH CHECK (true);
