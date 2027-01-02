-- A wait that ends in a new account: the invite it came with, the name a service gave, and
-- whether the address is shown to be theirs, so that only the name is left to ask.
ALTER TABLE sign_in_flows
    ADD COLUMN invite_hash text,
    ADD COLUMN name text,
    ADD COLUMN confirmed boolean NOT NULL DEFAULT false;
