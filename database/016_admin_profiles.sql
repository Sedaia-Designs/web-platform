CREATE SCHEMA admin;

CREATE TYPE admin.role AS ENUM ( 'root', 'sudoer', 'user' );
CREATE TABLE ADMIN.users    (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    username text NOT NULL UNIQUE CHECK (username = lower(username) AND char_length(username) BETWEEN 1 AND 64),
    display_name text NOT NULL CHECK (char_length(btrim(display_name)) BETWEEN 1 AND 100),
    password_hash text NOT NULL,
    role admin.role NOT NULL,
    webauthn_user_handle bytea NOT NULL UNIQUE CHECK (octet_length(webauthn_user_handle) = 64),
    password_reset_required boolean NOT NULL DEFAULT true,
    password_expires_at timestamptz,
    disabled_at timestamptz,
    failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
    locked_until timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT users_temporary_password_expires CHECK ( password_reset_required = (password_expires_at IS NOT NULL) )
);
CREATE UNIQUE INDEX users_single_root ON admin.users (role) WHERE role = 'root';

CREATE TABLE ADMIN.passkeys (
    credential_id text PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES admin.users(id) ON DELETE CASCADE,
    public_key_cose bytea NOT NULL,
    sign_count bigint NOT NULL DEFAULT 0 CHECK (sign_count >= 0),
    transports text[] NOT NULL DEFAULT '{}',
    backup_eligible bool NOT NULL,
    nickname text CHECK (char_length(btrim(nickname)) BETWEEN 1 AND 64),
    created_at timestamptz NOT NULL DEFAULT now(),
    last_used_at timestamptz
);
CREATE INDEX passkeys_user_id ON admin.passkeys (user_id);

CREATE TYPE admin.stage AS ENUM('password_verified', 'authenticated');
CREATE TABLE ADMIN.sessions (
    token_hash bytea PRIMARY KEY CHECK (octet_length(token_hash) = 32),
    user_id uuid NOT NULL REFERENCES admin.users(id) ON DELETE CASCADE,
    stage admin.stage NOT NULL DEFAULT 'password_verified',
    pending_challenge text,
    created_at timestamptz NOT NULL DEFAULT now(),
    last_activity_at timestamptz NOT NULL DEFAULT now(),
    absolute_expires_at timestamptz NOT NULL,
    elevated_until timestamptz,
    revoked_at timestamptz,
    ip inet,
    user_agent text,
    CONSTRAINT sessions_expires_after_creation CHECK ( absolute_expires_at > created_at ),
    CONSTRAINT sessions_elevation_needs_authentication CHECK ( elevated_until IS NULL OR stage = 'authenticated' )
);
CREATE INDEX sessions_user_id ON admin.sessions (user_id);

CREATE TABLE ADMIN.audit_log (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    occurred_at timestamptz NOT NULL DEFAULT now(),
    user_id uuid REFERENCES admin.users(id) ON DELETE SET NULL,
    username text,
    action text NOT NULL CHECK (action ~ '^[a-z_]+(\.[a-z_]+)+$'),
    result text NOT NULL CHECK (result IN ('success', 'failure', 'denied')),
    ip inet,
    user_agent text,
    details jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(details) = 'object')
);
CREATE INDEX audit_log_user_id_occurred_at ON admin.audit_log (user_id, occurred_at DESC);
CREATE INDEX audit_log_occurred_at ON admin.audit_log (occurred_at DESC);
