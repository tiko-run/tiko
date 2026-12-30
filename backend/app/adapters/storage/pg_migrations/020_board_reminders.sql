-- Reminders of every board, one row each, so a person's own are found without reading the boards
-- (spec 074). Who set one is kept here and never in the board: a public link sends the board whole.
CREATE TABLE board_reminders (
    workspace_id text NOT NULL,
    board_id text NOT NULL,
    reminder_id text NOT NULL,
    -- Empty: whoever owns the board now.
    set_by text REFERENCES users (id) ON DELETE SET NULL,
    note text NOT NULL,
    due_at timestamptz,
    snoozed_until timestamptz,
    repeat text,
    done boolean NOT NULL,
    watch jsonb,
    holder jsonb,
    -- Gone from the board; kept a while, so an undo finds who set it.
    removed_at timestamptz,
    PRIMARY KEY (board_id, reminder_id),
    -- A board that moves to another workspace takes its reminders along.
    FOREIGN KEY (workspace_id, board_id) REFERENCES boards (workspace_id, id)
        ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX board_reminders_set_by ON board_reminders (set_by)
    WHERE removed_at IS NULL AND NOT done;

GRANT SELECT, INSERT, UPDATE, DELETE ON board_reminders TO tiko_app, tiko_jobs;
ALTER TABLE board_reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE board_reminders FORCE ROW LEVEL SECURITY;
CREATE POLICY app_rows ON board_reminders TO tiko_app
    USING (workspace_id = nullif(current_setting('app.workspace_id', true), ''))
    WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), ''));
CREATE POLICY jobs_rows ON board_reminders TO tiko_jobs USING (true) WITH CHECK (true);
