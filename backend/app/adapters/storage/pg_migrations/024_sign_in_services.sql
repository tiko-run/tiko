-- Signing in with Google, Apple or GitHub: the wait begins before its address and code are known.
ALTER TABLE sign_in_flows
    ALTER COLUMN email DROP NOT NULL,
    ALTER COLUMN code_hash DROP NOT NULL,
    ALTER COLUMN code_expires_at DROP NOT NULL,
    DROP CONSTRAINT sign_in_flows_purpose_check,
    ADD CONSTRAINT sign_in_flows_purpose_check
        CHECK (purpose IN ('sign_in', 'confirm', 'email', 'add')),
    ADD COLUMN service text,
    -- Taken by the first answer of the service, so a second one finds nothing.
    ADD COLUMN nonce text,
    ADD COLUMN verifier text,
    -- Who the service says came.
    ADD COLUMN subject text,
    ADD COLUMN proven boolean NOT NULL DEFAULT false;

ALTER TABLE user_identities
    ADD COLUMN email text,
    ADD COLUMN added_at timestamptz NOT NULL DEFAULT now(),
    -- One account of a service for each person.
    ADD CONSTRAINT user_identities_one UNIQUE (user_id, provider);
