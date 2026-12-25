-- The audit log page: which session made an entry and whom it was about, and the reviews made of
-- entries. Entries stay immutable; acting on one adds a review row.

-- The public id of the session that acted: the first 32 hex digits of SHA-256 over its token hash,
-- as SESSION_ID_SQL computes it in the API. No foreign key, since sessions aren't keyed by it.
ALTER TABLE admin.audit_log
    ADD COLUMN session_id text CHECK (session_id ~ '^[0-9a-f]{32}$'),
    -- The account the action was done to, when that is another account.
    ADD COLUMN subject_user_id uuid REFERENCES admin.users (id) ON DELETE SET NULL;
CREATE INDEX audit_log_subject_user_id ON admin.audit_log (subject_user_id, id DESC)
    WHERE subject_user_id IS NOT NULL;
CREATE INDEX audit_log_session_id ON admin.audit_log (session_id) WHERE session_id IS NOT NULL;

CREATE TYPE admin.audit_review_status AS ENUM ('reported', 'flagged', 'acknowledged', 'resolved');

-- An entry's review state is its latest review row.
CREATE TABLE admin.audit_reviews (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    -- Nothing deletes log entries, so a review never loses its entry.
    entry_id bigint NOT NULL REFERENCES admin.audit_log (id),
    status admin.audit_review_status NOT NULL,
    note text CHECK (char_length(btrim(note)) BETWEEN 1 AND 1000),
    reviewer_id uuid REFERENCES admin.users (id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_reviews_entry_id ON admin.audit_reviews (entry_id, id DESC);

GRANT SELECT, INSERT ON admin.audit_reviews TO sedaia_admin_api;
-- Reviews are append-only, like the audit log. The default privileges would otherwise allow both.
REVOKE UPDATE, DELETE ON admin.audit_reviews FROM sedaia_admin_api;
