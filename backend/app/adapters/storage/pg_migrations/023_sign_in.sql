-- When the person last proved who they are in this session: a change of how they sign in asks
-- for it to be recent.
ALTER TABLE sessions ADD COLUMN proven_at timestamptz;

-- A sign-in, or a confirmation, that waits for the code sent by e-mail. Global: nobody's
-- workspace is known yet.
CREATE TABLE sign_in_flows (
    id text PRIMARY KEY,
    browser_hash text NOT NULL,
    purpose text NOT NULL CHECK (purpose IN ('sign_in', 'confirm', 'email')),
    user_id text REFERENCES users (id) ON DELETE CASCADE,
    email text NOT NULL,
    code_hash text NOT NULL,
    code_expires_at timestamptz NOT NULL,
    wrong integer NOT NULL DEFAULT 0,
    used_at timestamptz,
    expires_at timestamptz NOT NULL
);
CREATE INDEX sign_in_flows_expires ON sign_in_flows (expires_at);
CREATE INDEX sign_in_flows_user ON sign_in_flows (user_id) WHERE user_id IS NOT NULL;
GRANT SELECT, INSERT, UPDATE, DELETE ON sign_in_flows TO tiko_app, tiko_jobs;
