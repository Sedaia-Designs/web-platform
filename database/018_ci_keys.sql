-- CI publishing: people who manage a release project, and API keys that let a CI workflow send
-- release drafts to it.

-- A user who may change a release project's releases, beside the sudoers who may change any.
CREATE TABLE admin.release_project_managers (
    project_id uuid NOT NULL REFERENCES release_projects (id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES admin.users (id) ON DELETE CASCADE,
    granted_by uuid REFERENCES admin.users (id) ON DELETE SET NULL,
    granted_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (project_id, user_id)
);
CREATE INDEX release_project_managers_user_id ON admin.release_project_managers (user_id);

CREATE TYPE admin.api_key_scope AS ENUM ('draft', 'publish');

-- A token is `sedaia_ci_<lookup>_<secret>`; only the lookup and the SHA-256 of the whole token
-- are stored.
CREATE TABLE admin.api_keys (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    -- The public part of the token, used for lookup: 12 lowercase base32 characters.
    lookup text NOT NULL UNIQUE CHECK (lookup ~ '^[a-z2-7]{12}$'),
    secret_hash bytea NOT NULL CHECK (octet_length(secret_hash) = 32),
    project_id uuid NOT NULL REFERENCES release_projects (id) ON DELETE CASCADE,
    name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 64),
    scope admin.api_key_scope NOT NULL,
    -- Empty: every branch of the project. Otherwise branch keys it may write.
    branches text[] NOT NULL DEFAULT '{}',
    created_by uuid REFERENCES admin.users (id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    last_used_at timestamptz,
    last_used_ip inet,
    revoked_at timestamptz,
    revoked_by uuid REFERENCES admin.users (id) ON DELETE SET NULL,
    CONSTRAINT api_keys_expires_after_creation CHECK (expires_at > created_at),
    UNIQUE (project_id, name)
);
CREATE INDEX api_keys_project_id ON admin.api_keys (project_id);

-- The key that made an audit entry, when a key and not a person did.
ALTER TABLE admin.audit_log
    ADD COLUMN api_key_id uuid REFERENCES admin.api_keys (id) ON DELETE SET NULL;
CREATE INDEX audit_log_api_key_id ON admin.audit_log (api_key_id) WHERE api_key_id IS NOT NULL;

-- The key that created a release; a key may change only its own drafts.
ALTER TABLE releases
    ADD COLUMN created_by_api_key uuid REFERENCES admin.api_keys (id) ON DELETE SET NULL;
CREATE INDEX releases_created_by_api_key ON releases (created_by_api_key)
    WHERE created_by_api_key IS NOT NULL;

-- A key's uploads have no user: each upload belongs to exactly one of the two, and only its
-- owner can finish it.
ALTER TABLE admin.storage_uploads
    ADD COLUMN api_key_id uuid REFERENCES admin.api_keys (id) ON DELETE CASCADE,
    ALTER COLUMN user_id DROP NOT NULL,
    ADD CONSTRAINT storage_uploads_one_owner CHECK (num_nonnulls(user_id, api_key_id) = 1);
CREATE INDEX storage_uploads_api_key_id ON admin.storage_uploads (api_key_id)
    WHERE api_key_id IS NOT NULL;

GRANT SELECT, INSERT, UPDATE, DELETE ON admin.release_project_managers, admin.api_keys
    TO sedaia_admin_api;
