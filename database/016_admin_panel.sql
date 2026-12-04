-- The admin panel: its own schema for sign-in, sessions, storage access and the audit log;
-- row versions and display-order changes for the catalogs it edits; the /v2 render catalog;
-- and the least-privilege role behind the HYPERDRIVE_ADMIN binding.

-- Admin accounts, passkeys and sessions.
CREATE SCHEMA admin;

CREATE TYPE admin.role AS ENUM ('root', 'sudoer', 'user');

CREATE TABLE admin.users (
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
    last_failed_at timestamptz,
    locked_until timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT users_temporary_password_expires CHECK (password_reset_required = (password_expires_at IS NOT NULL))
);
CREATE UNIQUE INDEX users_single_root ON admin.users (role) WHERE role = 'root';

CREATE TABLE admin.passkeys (
    credential_id text PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES admin.users (id) ON DELETE CASCADE,
    public_key_cose bytea NOT NULL,
    sign_count bigint NOT NULL DEFAULT 0 CHECK (sign_count >= 0),
    transports text[] NOT NULL DEFAULT '{}',
    backup_eligible bool NOT NULL,
    nickname text CHECK (char_length(btrim(nickname)) BETWEEN 1 AND 64),
    created_at timestamptz NOT NULL DEFAULT now(),
    last_used_at timestamptz
);
CREATE INDEX passkeys_user_id ON admin.passkeys (user_id);

CREATE TYPE admin.stage AS ENUM ('password_verified', 'authenticated');

-- danger_confirmed is a single-use password confirmation for minor destructive actions within
-- a user's own space (deleting a blog post or a stored CDN file): `/auth/check` sets it and the
-- next guarded action consumes it. Dangerous operations (user management, administrative
-- actions) still need a passkey step-up (elevated_until).
CREATE TABLE admin.sessions (
    token_hash bytea PRIMARY KEY CHECK (octet_length(token_hash) = 32),
    user_id uuid NOT NULL REFERENCES admin.users (id) ON DELETE CASCADE,
    stage admin.stage NOT NULL DEFAULT 'password_verified',
    pending_challenge text,
    created_at timestamptz NOT NULL DEFAULT now(),
    last_activity_at timestamptz NOT NULL DEFAULT now(),
    absolute_expires_at timestamptz NOT NULL,
    elevated_until timestamptz,
    revoked_at timestamptz,
    ip inet,
    user_agent text,
    may_enroll boolean NOT NULL DEFAULT false,
    danger_confirmed boolean NOT NULL DEFAULT false,
    CONSTRAINT sessions_expires_after_creation CHECK (absolute_expires_at > created_at),
    CONSTRAINT sessions_elevation_needs_authentication CHECK (elevated_until IS NULL OR stage = 'authenticated'),
    CONSTRAINT sessions_enroll_needs_stage_one CHECK (NOT may_enroll OR stage = 'password_verified'),
    CONSTRAINT sessions_danger_confirmation_needs_authentication CHECK (NOT danger_confirmed OR stage = 'authenticated')
);
CREATE INDEX sessions_user_id ON admin.sessions (user_id);

CREATE TABLE admin.audit_log (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    occurred_at timestamptz NOT NULL DEFAULT now(),
    user_id uuid REFERENCES admin.users (id) ON DELETE SET NULL,
    username text,
    action text NOT NULL CHECK (action ~ '^[a-z_]+(\.[a-z_]+)+$'),
    result text NOT NULL CHECK (result IN ('success', 'failure', 'denied')),
    ip inet,
    user_agent text,
    details jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(details) = 'object')
);
CREATE INDEX audit_log_user_id_occurred_at ON admin.audit_log (user_id, occurred_at DESC);
CREATE INDEX audit_log_occurred_at ON admin.audit_log (occurred_at DESC);

-- Storage access.
CREATE TYPE admin.storage_level AS ENUM ('read', 'write', 'delete', 'manage');

CREATE TABLE admin.storage_grants (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    bucket text NOT NULL,
    -- '' is the bucket root; otherwise a folder ending in '/'.
    prefix text NOT NULL CHECK (
        prefix = '' OR (prefix ~ '^([A-Za-z0-9._-]+/)+$' AND prefix !~ '(^|/)\.{1,2}/')
    ),
    level admin.storage_level NOT NULL,
    -- The grantee. Groups add a nullable group_id beside it (see §10).
    user_id uuid NOT NULL REFERENCES admin.users (id) ON DELETE CASCADE,
    granted_by uuid REFERENCES admin.users (id) ON DELETE SET NULL,
    granted_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (bucket, prefix, user_id)
);
CREATE INDEX storage_grants_user_id ON admin.storage_grants (user_id);

-- Files uploaded through the panel: per-user usage, history and quotas.
CREATE TABLE admin.storage_objects (
    bucket text NOT NULL,
    key text NOT NULL,
    size_bytes bigint NOT NULL CHECK (size_bytes >= 0),
    content_type text,
    uploaded_by uuid REFERENCES admin.users (id) ON DELETE SET NULL,
    uploaded_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (bucket, key)
);
CREATE INDEX storage_objects_uploaded_by ON admin.storage_objects (uploaded_by);

-- Uploads that have a presigned URL but haven't been finalized.
CREATE TABLE admin.storage_uploads (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    bucket text NOT NULL,
    key text NOT NULL,
    expected_size bigint NOT NULL CHECK (expected_size > 0),
    content_type text NOT NULL,
    overwrite boolean NOT NULL,
    user_id uuid NOT NULL REFERENCES admin.users (id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL
);

-- Row versions for the admin panel's optimistic locking: every PATCH and DELETE sends the
-- updated_at it last read and matches on it. The trigger bumps it on every update, so no
-- write path can forget to, including the display_order shifts.
CREATE FUNCTION set_updated_at() RETURNS trigger
    LANGUAGE plpgsql AS
$$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END
$$;

ALTER TABLE project_renders ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE sacr_releases ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE sacr_artifacts ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE blender_development_artifacts ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();

CREATE TRIGGER project_renders_updated_at BEFORE UPDATE ON project_renders
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER sacr_releases_updated_at BEFORE UPDATE ON sacr_releases
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER sacr_artifacts_updated_at BEFORE UPDATE ON sacr_artifacts
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER blender_development_artifacts_updated_at BEFORE UPDATE ON blender_development_artifacts
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Render base paths are /<year>/renders/<slug>/ (render-catalog.md). NOT VALID enforces it
-- for new and updated rows only, so a row still on an older path (009's proof record in a
-- database built from these files) doesn't block this migration. Once every row conforms:
--   ALTER TABLE project_renders VALIDATE CONSTRAINT project_renders_base_path_format;
ALTER TABLE project_renders DROP CONSTRAINT project_renders_base_path_format;
ALTER TABLE project_renders
    ADD CONSTRAINT project_renders_base_path_format
        CHECK (base_path ~ '^/[0-9]{4}/renders/[a-z0-9]+(-[a-z0-9]+)*/$') NOT VALID;

-- Display order: 0 is the newest, so inserting a new newest row shifts the rest by one.
-- Deferrable unique constraints let a transaction SET CONSTRAINTS ... DEFERRED for the
-- shift. Postgres can't make an existing unique constraint deferrable, and the generated
-- names differ between databases, so find each one by its columns and recreate it.
DO $$
DECLARE
    target record;
    existing text;
BEGIN
    FOR target IN
        SELECT *
        FROM (VALUES
            ('sacr_releases', 'sacr_releases_display_order_key',
             ARRAY['branch_key', 'display_order']),
            ('sacr_artifacts', 'sacr_artifacts_display_order_key',
             ARRAY['branch_key', 'version', 'display_order']),
            ('blender_development_artifacts', 'blender_development_artifacts_display_order_key',
             ARRAY['branch_key', 'major_key', 'display_order'])
        ) AS t (table_name, constraint_name, columns)
    LOOP
        SELECT c.conname INTO existing
        FROM pg_constraint c
        WHERE c.conrelid = target.table_name::regclass
          AND c.contype = 'u'
          AND (SELECT array_agg(a.attname::text ORDER BY k.ordinality)
               FROM unnest(c.conkey) WITH ORDINALITY AS k (attnum, ordinality)
               JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum)
              = target.columns;
        IF existing IS NULL THEN
            RAISE EXCEPTION 'No unique constraint on %(%)',
                target.table_name, array_to_string(target.columns, ', ');
        END IF;
        EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', target.table_name, existing);
        EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I UNIQUE (%s) DEFERRABLE INITIALLY IMMEDIATE',
                       target.table_name, target.constraint_name,
                       (SELECT string_agg(quote_ident(col), ', ') FROM unnest(target.columns) AS col));
    END LOOP;
END
$$;

-- SACR versions carry their channel's prefix: R for release, B for beta, C for canary.
ALTER TABLE sacr_releases
    ADD CONSTRAINT sacr_releases_version_format
        CHECK (version ~ '^[RBC][0-9]+\.[0-9]+\.[0-9]+$'),
    ADD CONSTRAINT sacr_releases_version_branch
        CHECK (left(version, 1) = CASE branch_key
                                      WHEN 'release' THEN 'R'
                                      WHEN 'beta' THEN 'B'
                                      WHEN 'canary' THEN 'C'
                                  END);

-- Render catalog for the /v2 API and the admin render editor. It sits beside the legacy
-- project_renders table and render_catalog view, which /v1 keeps reading until cutover.
-- Rows are seeded separately (database/dev/creation_renders_seed.py), not by a migration.
--
-- A render is unpublished while publish_date is empty: its files live in R2 staging under
-- its id, so base_path stays empty until it is published to /<year>/renders/<slug>/. The
-- year and slug checks pass while either value is empty.
--
-- Deleting a render in the admin panel schedules it instead of removing it at once, so a
-- mistake can be restored. delete_after is when the API Worker's cron trigger removes the
-- render's files from R2 and then its row: a day after an unpublished render is deleted, and
-- seven days after a published one. Clearing it restores the render. While it is set, the
-- public catalog leaves the render out. purge_failed_at is when the cron trigger last failed to
-- remove a due render, so the next run tries the others first and a few failing renders can't
-- hold up the rest.
CREATE TABLE creation_renders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug TEXT NOT NULL,
    display_name TEXT NOT NULL,
    publish_date DATE,
    base_path TEXT,
    original_image TEXT NOT NULL,
    description TEXT NOT NULL,
    image_width INTEGER NOT NULL,
    image_height INTEGER NOT NULL,
    image_alt TEXT,
    tags TEXT[] NOT NULL DEFAULT '{}',
    upload_timestamp TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- When a preview or thumbnail was last stored, to version their URLs; null before then
    variants_updated_at TIMESTAMPTZ,
    hidden BOOLEAN NOT NULL DEFAULT FALSE,
    mature BOOLEAN NOT NULL DEFAULT FALSE,
    delete_after TIMESTAMPTZ,
    purge_failed_at TIMESTAMPTZ,
    CONSTRAINT creation_renders_base_path_key UNIQUE (base_path),
    CONSTRAINT creation_renders_slug_format CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    CONSTRAINT creation_renders_base_path_format
        CHECK (base_path ~ '^/[0-9]{4}/renders/[a-z0-9]+(-[a-z0-9]+)*/$'),
    CONSTRAINT creation_renders_original_image_format
        CHECK (original_image ~ '^[a-z0-9]+(-[a-z0-9]+)*\.(avif|png|jpe?g|webp)$'),
    CONSTRAINT creation_renders_image_size CHECK (image_width > 0 AND image_height > 0),
    CONSTRAINT creation_renders_tags_format
        CHECK (array_position(tags, NULL) IS NULL AND tags::TEXT = lower(tags::TEXT)),
    CONSTRAINT creation_renders_path_year
        CHECK (split_part(base_path, '/', 2) = EXTRACT(YEAR FROM publish_date)::TEXT),
    CONSTRAINT creation_renders_path_slug CHECK (base_path LIKE '%/' || slug || '/'),
    CONSTRAINT creation_renders_published_path
        CHECK (publish_date IS NULL OR base_path IS NOT NULL)
);

CREATE INDEX creation_renders_publish_order_idx
    ON creation_renders (publish_date DESC, slug)
    WHERE publish_date IS NOT NULL AND NOT hidden;

CREATE INDEX creation_renders_delete_after_idx
    ON creation_renders (delete_after)
    WHERE delete_after IS NOT NULL;

-- Storing a variant isn't an edit, so it leaves updated_at alone and an editor that has the row
-- open can still save. Nor is a failed purge.
CREATE TRIGGER creation_renders_updated_at BEFORE UPDATE ON creation_renders
    FOR EACH ROW
    WHEN (OLD.variants_updated_at IS NOT DISTINCT FROM NEW.variants_updated_at
        AND OLD.purge_failed_at IS NOT DISTINCT FROM NEW.purge_failed_at)
    EXECUTE FUNCTION set_updated_at();

-- "Today" for publish dates, in one fixed zone rather than the session's, so the public view,
-- the admin API and the admin panel agree on when a scheduled render goes public. The admin
-- panel's PUBLISH_TIME_ZONE in apps/sedaia-admin/src/lib/dates.ts must name the same zone.
CREATE FUNCTION catalog_today() RETURNS date
    LANGUAGE sql STABLE AS
$$
SELECT (now() AT TIME ZONE 'America/Chicago')::date
$$;

-- Public catalog: a future publish date schedules a render, so the view filters on
-- catalog_today(), which the partial index above cannot.
CREATE VIEW creation_render_catalog AS
SELECT COALESCE(
    jsonb_agg(
        jsonb_build_object(
            'id', r.id,
            'slug', r.slug,
            'displayName', r.display_name,
            'publishDate', r.publish_date,
            'basePath', r.base_path,
            'originalImage', r.original_image,
            'imagePath', r.base_path || r.original_image,
            'imageWidth', r.image_width,
            'imageHeight', r.image_height,
            'imageAlt', COALESCE(r.image_alt, r.display_name),
            'description', r.description,
            'tags', r.tags,
            'mature', r.mature,
            'uploadTimestamp', r.upload_timestamp
        ) ORDER BY r.publish_date DESC, r.slug
    ),
    '[]'::jsonb
) AS data
FROM creation_renders r
WHERE r.publish_date <= catalog_today() AND NOT r.hidden AND r.delete_after IS NULL;

-- The least-privilege role behind the HYPERDRIVE_ADMIN binding. In production, create
-- sedaia_admin_api in the Neon console (Roles -> New role) before applying this, so Neon
-- generates its password and it never appears in the repository. Elsewhere (the local dev
-- database, a production copy) the role is created here without a login.
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'sedaia_admin_api') THEN
        CREATE ROLE sedaia_admin_api NOLOGIN;
    END IF;
END
$$;

-- The admin schema: sign-in, sessions, storage grants and the audit log.
GRANT USAGE ON SCHEMA admin TO sedaia_admin_api;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA admin TO sedaia_admin_api;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA admin TO sedaia_admin_api;
-- The audit log is append-only.
REVOKE UPDATE, DELETE ON admin.audit_log FROM sedaia_admin_api;
-- Admin tables and sequences created later by the same owner get the same grants.
ALTER DEFAULT PRIVILEGES IN SCHEMA admin
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO sedaia_admin_api;
ALTER DEFAULT PRIVILEGES IN SCHEMA admin
    GRANT USAGE ON SEQUENCES TO sedaia_admin_api;

-- The catalogs: editable tables, plus read-only branches and the public views.
GRANT USAGE ON SCHEMA public TO sedaia_admin_api;
GRANT SELECT, INSERT, UPDATE, DELETE ON
    project_renders, sacr_releases, sacr_artifacts, blender_development_artifacts, creation_renders
    TO sedaia_admin_api;
GRANT SELECT ON
    sacr_branches, blender_development_branches,
    render_catalog, sacr_download_catalog, blender_development_download_catalog,
    creation_render_catalog
    TO sedaia_admin_api;
