CREATE TABLE notes (
    workspace_id text PRIMARY KEY REFERENCES public.workspaces (id) ON DELETE CASCADE,
    text text NOT NULL,
    written_by text REFERENCES public.users (id) ON DELETE SET NULL,
    written_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notes_written_by ON notes (written_by);
