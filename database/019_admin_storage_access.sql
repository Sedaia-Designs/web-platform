CREATE TYPE admin.storage_level AS ENUM ('read', 'write', 'delete', 'manage');

CREATE TABLE admin.storage_grants
(
    id         uuid PRIMARY KEY             DEFAULT gen_random_uuid(),
    bucket     text                NOT NULL,
    -- '' is the bucket root; otherwise a folder ending in '/'.
    prefix     text                NOT NULL CHECK (
        prefix = '' OR (prefix ~ '^([A-Za-z0-9._-]+/)+$' AND prefix !~ '(^|/)\.{1,2}/')
        ),
    level      admin.storage_level NOT NULL,
    -- The grantee. Groups add a nullable group_id beside it (see §10).
    user_id    uuid                NOT NULL REFERENCES admin.users (id) ON DELETE CASCADE,
    granted_by uuid                REFERENCES admin.users (id) ON DELETE SET NULL,
    granted_at timestamptz         NOT NULL DEFAULT now(),
    UNIQUE (bucket, prefix, user_id)
);
CREATE INDEX storage_grants_user_id ON admin.storage_grants (user_id);

-- Files uploaded through the panel: per-user usage, history and quotas.
CREATE TABLE admin.storage_objects
(
    bucket       text        NOT NULL,
    key          text        NOT NULL,
    size_bytes   bigint      NOT NULL CHECK (size_bytes >= 0),
    content_type text,
    uploaded_by  uuid        REFERENCES admin.users (id) ON DELETE SET NULL,
    uploaded_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (bucket, key)
);
CREATE INDEX storage_objects_uploaded_by ON admin.storage_objects (uploaded_by);

-- Uploads that have a presigned URL but haven't been finalized.
CREATE TABLE admin.storage_uploads
(
    id            uuid PRIMARY KEY     DEFAULT gen_random_uuid(),
    bucket        text        NOT NULL,
    key           text        NOT NULL,
    expected_size bigint      NOT NULL CHECK (expected_size > 0),
    content_type  text        NOT NULL,
    overwrite     boolean     NOT NULL,
    user_id       uuid        NOT NULL REFERENCES admin.users (id) ON DELETE CASCADE,
    created_at    timestamptz NOT NULL DEFAULT now(),
    expires_at    timestamptz NOT NULL
);