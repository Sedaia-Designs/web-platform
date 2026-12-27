-- The admin panel and the /v2 API: the admin schema (accounts, passkeys, sessions, invites,
-- storage access, CI keys and the audit log); row versions and display-order changes for the
-- legacy catalogs it edits; the /v2 render catalog; release management; the daily analytics
-- rollups; and the least-privilege role behind the HYPERDRIVE_ADMIN binding.
--
-- Combines the former 016 to 021, which never reached production, into one file (2026-12-25).
-- It runs in one transaction, so a failure leaves the database as it was.

-- region Accounts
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
    -- Stored lowercase. Empty for accounts without one, such as root.
    email text UNIQUE
        CHECK (email = lower(email) AND char_length(email) BETWEEN 3 AND 254 AND email ~ '^[^@\s]+@[^@\s]+$'),
    -- The R2 key of the account's profile picture in the asset bucket, served on the asset CDN.
    -- Empty for an account without one. Always `avatars/<the account's id>/<name>.<ext>`: the
    -- folder ties the file to its account, and each upload takes a new name, so a replaced image
    -- never needs a cache purge.
    avatar_key text,
    CONSTRAINT users_temporary_password_expires CHECK (password_reset_required = (password_expires_at IS NOT NULL)),
    CONSTRAINT users_avatar_key_format
        CHECK (avatar_key ~ ('^avatars/' || id::text || '/[a-z0-9_-]{1,64}\.(avif|png|jpg|webp)$'))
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

-- Email invites: a sudoer invites someone by address, and the invite's token lets them set up the
-- account. Email never signs anyone in or recovers an account. Only the SHA-256 of an invite's
-- token is stored.
CREATE TABLE admin.invites (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
    user_id uuid NOT NULL REFERENCES admin.users (id) ON DELETE CASCADE,
    invited_by uuid REFERENCES admin.users (id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    used_at timestamptz,
    revoked_at timestamptz,
    CONSTRAINT invites_expires_after_creation CHECK (expires_at > created_at),
    CONSTRAINT invites_not_used_and_revoked CHECK (used_at IS NULL OR revoked_at IS NULL)
);
CREATE INDEX invites_user_id ON admin.invites (user_id);
-- An account has at most one open invite, so sending another first revokes it.
CREATE UNIQUE INDEX invites_one_open_per_user ON admin.invites (user_id)
    WHERE used_at IS NULL AND revoked_at IS NULL;

-- A new email address waiting to be confirmed. The account keeps its old address until the link
-- emailed to the new one is opened; only the link's token hash is stored. One per account:
-- asking again replaces it. Confirming or cancelling deletes the row, and the cron trigger
-- deletes expired ones. The address isn't unique here: the first account to confirm it gets it.
CREATE TABLE admin.email_changes (
    user_id uuid PRIMARY KEY REFERENCES admin.users (id) ON DELETE CASCADE,
    token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
    email text NOT NULL
        CHECK (email = lower(email) AND char_length(email) BETWEEN 3 AND 254 AND email ~ '^[^@\s]+@[^@\s]+$'),
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    CONSTRAINT email_changes_expires_after_creation CHECK (expires_at > created_at)
);
-- endregion

-- region Storage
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
-- endregion

-- region Legacy Catalogs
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

-- 002's Rig UI import table, which 015 left in place. The Rig UI now ships inside SACR releases,
-- its version recorded per release in release_listing_versions, so the table and its rows go.
DROP TABLE IF EXISTS project_sakura_rig_interface_artifacts;
-- endregion

-- region Renders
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
-- endregion

-- region Releases
-- Release management for downloadable projects (Sakura Character Rig, Blender Development and
-- later apps), edited through /v2/admin/releases. These tables sit beside the legacy sacr_* and
-- blender_development_* tables, which /v1 keeps reading until its catalogs are re-pointed here.
-- Legacy rows are copied in separately (database/dev/releases_seed.sql), not by a migration.
-- See .scratchbook/release-management-plan.md.

-- A downloadable product with its own CDN folder under downloads/.
CREATE TABLE release_projects (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    name TEXT NOT NULL CHECK (length(btrim(name)) > 0),
    -- e.g. 'blender/sakura-character-rig/'. The API locks it once a release is published.
    cdn_prefix TEXT NOT NULL UNIQUE CHECK (cdn_prefix ~ '^([a-z0-9]+(-[a-z0-9]+)*/)+$'),
    -- false: exactly one build per release (release_builds_single_build below).
    multi_build BOOLEAN NOT NULL,
    -- true: <branch>/<prefix><major>/<version>/<file>; false: <branch>/<prefix><major>/<file>.
    version_folders BOOLEAN NOT NULL,
    -- Labels a release's requires_version, e.g. 'Blender'.
    target_software TEXT,
    repository_url TEXT CHECK (repository_url ~ '^https://\S+$'),
    -- Tokens: {version} {prefix} {branch}.
    git_tag_format TEXT NOT NULL DEFAULT 'v{version}' CHECK (git_tag_format LIKE '%{version}%'),
    -- A suggestion for new builds' file names only. Tokens: {version} {prefix} {branch} {build}.
    file_name_template TEXT,
    -- Suggested changelog headings (Added, Fixed...).
    changelog_presets TEXT[] NOT NULL DEFAULT '{}' CHECK (array_position(changelog_presets, NULL) IS NULL),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A release channel. Its one-letter prefix is shown before versions (R7.4.1) and names the
-- major's CDN folder (R7). The API locks keys and prefixes once the project has a published
-- release, because they form download URLs.
CREATE TABLE release_branches (
    project_id UUID NOT NULL REFERENCES release_projects (id),
    branch_key TEXT NOT NULL CHECK (branch_key ~ '^[a-z]+$'),
    prefix CHAR(1) NOT NULL CHECK (prefix ~ '^[A-Z]$'),
    description TEXT NOT NULL,
    display_order SMALLINT NOT NULL CHECK (display_order >= 0),
    PRIMARY KEY (project_id, branch_key),
    UNIQUE (project_id, prefix),
    UNIQUE (project_id, display_order) DEFERRABLE INITIALLY IMMEDIATE
);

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

-- API keys that let a CI workflow send release drafts to a project. A token is
-- `sedaia_ci_<lookup>_<secret>`; only the lookup and the SHA-256 of the whole token are stored.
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

-- Semver precedence as a string that sorts in the "C" collation: each number is prefixed with
-- its length, so 10 sorts after 9; a release ends in '~', above a prerelease's '!' and its
-- identifiers, which are numbers (marked '1', compared as numbers) below words (marked '2',
-- compared as ASCII) and separated by ' ', below every identifier character, so a shorter list
-- sorts first (beta < beta.1 < beta.2 < beta.10 < rc).
CREATE FUNCTION release_version_sort(version TEXT) RETURNS TEXT
    LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS
$$
SELECT (SELECT string_agg(lpad(length(n)::TEXT, 2, '0') || n, '.' ORDER BY i)
        FROM unnest(string_to_array(v.core, '.')) WITH ORDINALITY AS c (n, i))
    || CASE WHEN v.pre = '' THEN '~'
            ELSE '!' || (SELECT string_agg(CASE WHEN id ~ '^[0-9]+$'
                                                THEN '1' || lpad(length(id)::TEXT, 2, '0') || id
                                                ELSE '2' || id END, ' ' ORDER BY i)
                         FROM unnest(string_to_array(v.pre, '.')) WITH ORDINALITY AS p (id, i))
       END
FROM (SELECT split_part(version, '-', 1) AS core,
             substr(version, length(split_part(version, '-', 1)) + 2) AS pre) v
$$;

-- One version on one branch. Versions are stored without their branch prefix, so the same
-- number can exist on two branches (B7.0.0 and R7.0.0).
--
-- A release is a draft while publish_date is empty, with its builds' files in R2 staging under
-- each build's id; a future publish_date schedules it. Releases sort by version_sort rather than a hand-kept
-- order. undated marks a published release whose real date isn't known (most legacy SACR betas
-- and canaries): its publish_date only makes it public, and the catalog shows no date.
--
-- Deleting schedules removal, as for creation_renders: delete_after is when the API Worker's
-- cron trigger removes the release's files and then its row, and clearing it restores the
-- release. purge_failed_at is when that last failed, so the next run tries the others first.
CREATE TABLE releases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL,
    branch_key TEXT NOT NULL,
    version TEXT NOT NULL
        CHECK (version ~ '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?$'),
    -- substring() rather than a cast, so a malformed version fails the check above, not the cast.
    major INTEGER GENERATED ALWAYS AS (substring(version FROM '^[0-9]+')::INTEGER) STORED,
    version_sort TEXT COLLATE "C" GENERATED ALWAYS AS (release_version_sort(version)) STORED,
    -- Null: the project's name. Set for releases under an older name.
    product_name TEXT,
    publish_date DATE,
    undated BOOLEAN NOT NULL DEFAULT FALSE,
    -- The target software's version, e.g. Blender '5.0', and whether the release stated it or it
    -- was the version current when the release came out.
    requires_version TEXT,
    requires_version_basis TEXT CHECK (requires_version_basis IN ('stated', 'current at release')),
    license_name TEXT,
    -- The changelog as one Markdown document, as written in the editor or sent by a CI
    -- workflow. Its highest-level headings are its sections (## Added, ## Fixed).
    changelog_md TEXT NOT NULL DEFAULT '',
    -- Free-form Markdown beside the changelog: a summary, install steps, known issues.
    notes_md TEXT NOT NULL DEFAULT '',
    hidden BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    delete_after TIMESTAMPTZ,
    purge_failed_at TIMESTAMPTZ,
    -- The key that created the release; a key may change only its own drafts.
    created_by_api_key uuid REFERENCES admin.api_keys (id) ON DELETE SET NULL,
    FOREIGN KEY (project_id, branch_key) REFERENCES release_branches (project_id, branch_key),
    UNIQUE (project_id, branch_key, version),
    -- The target of release_status_labels' composite foreign key.
    UNIQUE (id, project_id, branch_key),
    -- The target of release_listing_versions' composite foreign key.
    UNIQUE (id, project_id),
    CHECK ((requires_version IS NULL) = (requires_version_basis IS NULL)),
    CONSTRAINT releases_undated_published CHECK (NOT undated OR publish_date IS NOT NULL)
);

CREATE INDEX releases_order_idx ON releases (project_id, branch_key, version_sort DESC);

CREATE INDEX releases_delete_after_idx ON releases (delete_after) WHERE delete_after IS NOT NULL;

CREATE INDEX releases_created_by_api_key ON releases (created_by_api_key)
    WHERE created_by_api_key IS NOT NULL;

-- One downloadable file in a release. Until it is published, its file waits in R2 at
-- staging/releases/<id>/<file_name>; publishing copies it to cdn_path (without downloads/),
-- which is never overwritten. size_bytes, sha256, content_type and uploaded_at are set together
-- once an upload is verified. Builds keep an explicit order: Pack, Standard, Lite is a choice,
-- not a sort.
CREATE TABLE release_builds (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    release_id UUID NOT NULL REFERENCES releases (id) ON DELETE CASCADE,
    build_key TEXT NOT NULL CHECK (build_key ~ '^[A-Za-z0-9][A-Za-z0-9._-]*$'),
    label TEXT NOT NULL CHECK (length(btrim(label)) > 0),
    notes TEXT,
    file_name TEXT NOT NULL CHECK (file_name ~ '^[A-Za-z0-9][A-Za-z0-9._+-]*$' AND file_name !~ '\.\.'),
    size_bytes BIGINT CHECK (size_bytes > 0),
    sha256 CHAR(64) CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    content_type TEXT,
    uploaded_at TIMESTAMPTZ,
    cdn_path TEXT UNIQUE CHECK (cdn_path ~ '^([a-z0-9]+(-[a-z0-9]+)*/)+[A-Z][0-9]+/'),
    published_at TIMESTAMPTZ,
    display_order INTEGER NOT NULL CHECK (display_order >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    delete_after TIMESTAMPTZ,
    purge_failed_at TIMESTAMPTZ,
    UNIQUE (release_id, build_key),
    UNIQUE (release_id, file_name),
    UNIQUE (release_id, display_order) DEFERRABLE INITIALLY IMMEDIATE,
    CONSTRAINT release_builds_upload_complete
        CHECK ((size_bytes IS NULL) = (sha256 IS NULL) AND (sha256 IS NULL) = (uploaded_at IS NULL)),
    CONSTRAINT release_builds_published_file
        CHECK (published_at IS NULL OR (cdn_path IS NOT NULL AND sha256 IS NOT NULL)),
    CONSTRAINT release_builds_path_file_name
        CHECK (cdn_path IS NULL OR right(cdn_path, length(file_name) + 1) = '/' || file_name)
);

CREATE INDEX release_builds_delete_after_idx ON release_builds (delete_after) WHERE delete_after IS NOT NULL;

-- Badges on a release. The composite foreign key copies the release's project and branch into
-- the row, so the partial unique indexes below can keep an exclusive label on one release at a
-- time while the copies can't disagree with the release. It has no ON UPDATE action, so a
-- labelled release can't move to another branch. The API refuses labels on drafts and Latest
-- together with Deprecated.
CREATE TABLE release_status_labels (
    release_id UUID NOT NULL,
    project_id UUID NOT NULL,
    branch_key TEXT NOT NULL,
    label TEXT NOT NULL CHECK (label IN ('latest', 'recommended', 'lts', 'deprecated')),
    set_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    set_by UUID REFERENCES admin.users (id) ON DELETE SET NULL,
    PRIMARY KEY (release_id, label),
    FOREIGN KEY (release_id, project_id, branch_key)
        REFERENCES releases (id, project_id, branch_key) ON DELETE CASCADE
);

-- Latest is exclusive within a branch, Recommended within a project.
CREATE UNIQUE INDEX release_status_latest ON release_status_labels (project_id, branch_key, label)
    WHERE label = 'latest';
CREATE UNIQUE INDEX release_status_recommended ON release_status_labels (project_id, label)
    WHERE label = 'recommended';

-- A project's listing on an outside marketplace (JetBrains Marketplace, Blender Extensions).
-- Platforms are code, in the @sedaia/lib registry, so platform is a registry key and fields are
-- checked against the platform's schema by the API before any write; here they only have to be
-- an object. identity is the registry's identity(fields), e.g. the plugin id, so no plugin can be
-- listed twice. A sync stores the platform's data in snapshot, with the page_url and state the
-- registry computes from it, so the catalog view needs no platform rules. A failed sync keeps
-- the last snapshot, records sync_error and sets state to missing (the platform doesn't know the
-- listing) or error (anything else), so a listing may have no snapshot but still have a state and,
-- when it can be worked out from fields, a page_url. hidden is the admin's own switch, apart from
-- the platform's state. See .scratchbook/archive/marketplace-listings-plan.md.
CREATE TABLE release_listings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES release_projects (id) ON DELETE CASCADE,
    platform TEXT NOT NULL CHECK (platform ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    fields JSONB NOT NULL CHECK (jsonb_typeof(fields) = 'object'),
    identity TEXT NOT NULL CHECK (length(btrim(identity)) > 0),
    -- Null until the first successful sync.
    snapshot JSONB CHECK (jsonb_typeof(snapshot) = 'object'),
    page_url TEXT CHECK (page_url ~ '^https://\S+$'),
    state TEXT CHECK (state IN ('live', 'pending', 'unavailable', 'missing', 'error')),
    -- The last sync attempt, successful or not.
    synced_at TIMESTAMPTZ,
    -- The last failure, cleared on success.
    sync_error TEXT,
    hidden BOOLEAN NOT NULL DEFAULT FALSE,
    -- When set, each release may record the listing's version for it in release_listing_versions;
    -- otherwise the listing uses the release's own version. Turning it off keeps the rows.
    per_release_versions BOOLEAN NOT NULL DEFAULT FALSE,
    -- What the API accepts as a release's version of the listing: full semver, or any text without spaces.
    version_scheme TEXT NOT NULL DEFAULT 'semver' CHECK (version_scheme IN ('semver', 'free')),
    display_order SMALLINT NOT NULL CHECK (display_order >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (platform, identity),
    -- The target of release_listing_versions' composite foreign key.
    UNIQUE (id, project_id),
    UNIQUE (project_id, display_order) DEFERRABLE INITIALLY IMMEDIATE,
    -- A snapshot comes with the page URL and state computed from it.
    CONSTRAINT release_listings_snapshot_has_state_and_page_url
        CHECK (snapshot IS NULL OR (state IS NOT NULL AND page_url IS NOT NULL)),
    -- Only a failed sync leaves a state without a snapshot.
    CONSTRAINT release_listings_snapshotless_state_is_failure
        CHECK (snapshot IS NOT NULL OR state IS NULL OR state IN ('error', 'missing'))
);

-- The version a listing with per_release_versions has for a release, free text without spaces
-- because platforms number versions their own way. The composite keys keep the release and the
-- listing in the same project, and the row goes with either of them.
CREATE TABLE release_listing_versions (
    release_id UUID NOT NULL,
    listing_id UUID NOT NULL,
    project_id UUID NOT NULL,
    version TEXT NOT NULL CHECK (version ~ '^\S+$' AND length(version) <= 64),
    PRIMARY KEY (release_id, listing_id),
    FOREIGN KEY (release_id, project_id) REFERENCES releases (id, project_id) ON DELETE CASCADE,
    FOREIGN KEY (listing_id, project_id) REFERENCES release_listings (id, project_id) ON DELETE CASCADE
);

-- Row versions for optimistic locking. A failed purge isn't an edit, so an editor that has the
-- row open can still save.
CREATE TRIGGER release_projects_updated_at BEFORE UPDATE ON release_projects
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER releases_updated_at BEFORE UPDATE ON releases
    FOR EACH ROW
    WHEN (OLD.purge_failed_at IS NOT DISTINCT FROM NEW.purge_failed_at)
    EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER release_builds_updated_at BEFORE UPDATE ON release_builds
    FOR EACH ROW
    WHEN (OLD.purge_failed_at IS NOT DISTINCT FROM NEW.purge_failed_at)
    EXECUTE FUNCTION set_updated_at();
-- Only the admin's columns: a sync writes snapshot, page_url, state, synced_at and sync_error,
-- which must not make an open form stale.
CREATE TRIGGER release_listings_updated_at BEFORE UPDATE OF fields, hidden, per_release_versions, version_scheme, display_order ON release_listings
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- A single-build project holds one build per release. The API checks first, for a clear 409;
-- this keeps two builds added at once from both getting in. Locking the release row (NO KEY
-- UPDATE, which the foreign key checks' KEY SHARE locks don't block) makes concurrent inserts
-- count one after the other.
CREATE FUNCTION release_builds_single_build() RETURNS trigger
    LANGUAGE plpgsql AS
$$
DECLARE
    multi BOOLEAN;
BEGIN
    SELECT p.multi_build INTO multi
    FROM releases r
    JOIN release_projects p ON p.id = r.project_id
    WHERE r.id = NEW.release_id
    FOR NO KEY UPDATE OF r;
    IF NOT multi AND (SELECT count(*) FROM release_builds WHERE release_id = NEW.release_id) > 1 THEN
        RAISE EXCEPTION 'Release % belongs to a single-build project and already has a build', NEW.release_id
            USING ERRCODE = 'check_violation', CONSTRAINT = 'release_builds_single_build';
    END IF;
    RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER release_builds_single_build AFTER INSERT OR UPDATE OF release_id ON release_builds
    FOR EACH ROW EXECUTE FUNCTION release_builds_single_build();

-- Nor can a project become single-build while a release has more than one build.
CREATE FUNCTION release_projects_single_build() RETURNS trigger
    LANGUAGE plpgsql AS
$$
BEGIN
    IF EXISTS (
        SELECT FROM release_builds b
        JOIN releases r ON r.id = b.release_id
        WHERE r.project_id = NEW.id
        GROUP BY b.release_id
        HAVING count(*) > 1
    ) THEN
        RAISE EXCEPTION 'Project % has a release with more than one build', NEW.slug
            USING ERRCODE = 'check_violation', CONSTRAINT = 'release_builds_single_build';
    END IF;
    RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER release_projects_single_build AFTER UPDATE OF multi_build ON release_projects
    FOR EACH ROW
    WHEN (OLD.multi_build AND NOT NEW.multi_build)
    EXECUTE FUNCTION release_projects_single_build();

-- Public catalog for /v2/products: one document per project, with branches in display order and
-- each branch's public releases, highest version first. A release is public once its
-- publish_date has arrived (catalog_today(), as for renders), unless it is hidden or scheduled
-- for deletion; it lists only its published builds that aren't being deleted. Paths are
-- relative to downloads/, as in the legacy catalogs. listings are the project's marketplace
-- listings in display order that have a state and aren't hidden by the admin, whatever the state:
-- an unavailable, missing or error listing shows its status, and snapshot and pageUrl are JSON
-- null for an error or missing listing that has none. A release's listingVersions are the
-- {platform, identity, version} rows recorded for it by those listings that have
-- per_release_versions, in the listings' order; the API adds each listing's name and pageUrl,
-- and each platform's name and domain from the registry.
CREATE VIEW release_catalog AS
SELECT p.slug AS project_slug,
       jsonb_build_object(
           'slug', p.slug,
           'name', p.name,
           'targetSoftware', p.target_software,
           'repositoryUrl', p.repository_url,
           'branches', COALESCE((
               SELECT jsonb_agg(jsonb_build_object(
                   'key', b.branch_key,
                   'prefix', b.prefix,
                   'description', b.description,
                   'releases', COALESCE((
                       SELECT jsonb_agg(jsonb_build_object(
                           'id', r.id,
                           'version', r.version,
                           'displayVersion', b.prefix || r.version,
                           'major', b.prefix || r.major,
                           'productName', COALESCE(r.product_name, p.name),
                           'publishDate', CASE WHEN NOT r.undated THEN r.publish_date END,
                           'requiresVersion', r.requires_version,
                           'requiresVersionBasis', r.requires_version_basis,
                           'license', r.license_name,
                           'gitTag', replace(replace(replace(p.git_tag_format,
                               '{version}', r.version), '{prefix}', b.prefix), '{branch}', b.branch_key),
                           'changelog', r.changelog_md,
                           'notes', r.notes_md,
                           'labels', COALESCE((
                               SELECT jsonb_agg(l.label ORDER BY l.label)
                               FROM release_status_labels l
                               WHERE l.release_id = r.id
                           ), '[]'::jsonb),
                           'listingVersions', COALESCE((
                               SELECT jsonb_agg(jsonb_build_object(
                                   'platform', m.platform,
                                   'identity', m.identity,
                                   'version', v.version
                               ) ORDER BY m.display_order)
                               FROM release_listing_versions v
                               JOIN release_listings m ON m.id = v.listing_id
                               WHERE v.release_id = r.id
                                 AND m.per_release_versions
                                 AND NOT m.hidden
                                 AND m.state IS NOT NULL
                           ), '[]'::jsonb),
                           'builds', COALESCE((
                               SELECT jsonb_agg(jsonb_build_object(
                                   'buildKey', a.build_key,
                                   'label', a.label,
                                   'notes', a.notes,
                                   'fileName', a.file_name,
                                   'path', a.cdn_path,
                                   'sizeBytes', a.size_bytes,
                                   'sha256', a.sha256,
                                   'contentType', a.content_type
                               ) ORDER BY a.display_order)
                               FROM release_builds a
                               WHERE a.release_id = r.id
                                 AND a.published_at IS NOT NULL
                                 AND a.delete_after IS NULL
                           ), '[]'::jsonb)
                       ) ORDER BY r.version_sort DESC)
                       FROM releases r
                       WHERE r.project_id = b.project_id
                         AND r.branch_key = b.branch_key
                         AND r.publish_date <= catalog_today()
                         AND NOT r.hidden
                         AND r.delete_after IS NULL
                   ), '[]'::jsonb)
               ) ORDER BY b.display_order)
               FROM release_branches b
               WHERE b.project_id = p.id
           ), '[]'::jsonb),
           'listings', COALESCE((
               SELECT jsonb_agg(jsonb_build_object(
                   'platform', m.platform,
                   'pageUrl', m.page_url,
                   'state', m.state,
                   'fields', m.fields,
                   'snapshot', m.snapshot
               ) ORDER BY m.display_order)
               FROM release_listings m
               WHERE m.project_id = p.id
                 AND NOT m.hidden
                 AND m.state IS NOT NULL
           ), '[]'::jsonb)
       ) AS data
FROM release_projects p;

-- The two existing projects and their branches, so the first release needs no setup. Branch
-- descriptions come from the legacy tables.
INSERT INTO release_projects
    (slug, name, cdn_prefix, multi_build, version_folders, target_software, file_name_template, changelog_presets)
VALUES
    ('sakura-character-rig', 'Sakura Character Rig', 'blender/sakura-character-rig/', TRUE, TRUE, 'Blender',
     'SACR.{prefix}{version}_{build}.blend', ARRAY['Added', 'Changed', 'Fixed', 'Removed', 'Lite Rig', 'Known Issues']),
    ('blender-development', 'Blender Development', 'jetbrains/blender-pycharm/', FALSE, FALSE, 'JetBrains IDEs',
     'BlenderPythonDevelopment-{version}.zip', ARRAY['Added', 'Changed', 'Fixed', 'Removed', 'Known Issues']);

INSERT INTO release_branches (project_id, branch_key, prefix, description, display_order)
SELECT p.id, b.branch_key,
       CASE b.branch_key WHEN 'release' THEN 'R' WHEN 'beta' THEN 'B' WHEN 'canary' THEN 'C' END,
       b.description, b.display_order
FROM sacr_branches b, release_projects p
WHERE p.slug = 'sakura-character-rig';

INSERT INTO release_branches (project_id, branch_key, prefix, description, display_order)
SELECT p.id, b.branch_key,
       CASE b.branch_key WHEN 'beta' THEN 'B' WHEN 'canary' THEN 'C' END,
       b.description, b.display_order
FROM blender_development_branches b, release_projects p
WHERE p.slug = 'blender-development';

-- The two marketplace listings, unsynced: the hourly sync fills in their snapshots on its first
-- run. The identity is the listing's key on its platform, as listingIdentity computes it.
INSERT INTO release_listings (project_id, platform, fields, identity, per_release_versions, display_order)
SELECT p.id, l.platform, l.fields::jsonb, l.identity, l.per_release_versions, l.display_order
FROM (VALUES
    ('blender-development', 'jetbrains-marketplace', '{"pluginId": "33424", "channels": {"beta": "dev"}}', '33424', FALSE, 0),
    ('sakura-character-rig', 'blender-extensions', '{"extensionId": "Sakura_Rig_GUI"}', 'Sakura_Rig_GUI', TRUE, 0)
) AS l (slug, platform, fields, identity, per_release_versions, display_order)
JOIN release_projects p ON p.slug = l.slug;
-- endregion

-- region Uploads
-- Uploads that have a presigned URL but haven't been finalized. Each belongs to exactly one
-- user or CI key, and only its owner can finish it.
CREATE TABLE admin.storage_uploads (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    bucket text NOT NULL,
    key text NOT NULL,
    expected_size bigint NOT NULL CHECK (expected_size > 0),
    content_type text NOT NULL,
    overwrite boolean NOT NULL,
    user_id uuid REFERENCES admin.users (id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    -- A build's upload declares its file's SHA-256 when it starts; finishing it compares the
    -- uploaded object against that. The storage panel's uploads leave it empty.
    sha256 char(64) CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    api_key_id uuid REFERENCES admin.api_keys (id) ON DELETE CASCADE,
    CONSTRAINT storage_uploads_one_owner CHECK (num_nonnulls(user_id, api_key_id) = 1)
);
-- Finishing or restarting an upload looks it up by its object.
CREATE INDEX storage_uploads_object ON admin.storage_uploads (bucket, key);
CREATE INDEX storage_uploads_api_key_id ON admin.storage_uploads (api_key_id)
    WHERE api_key_id IS NOT NULL;
-- endregion

-- region Audit Log
CREATE TABLE admin.audit_log (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    occurred_at timestamptz NOT NULL DEFAULT now(),
    user_id uuid REFERENCES admin.users (id) ON DELETE SET NULL,
    username text,
    action text NOT NULL CHECK (action ~ '^[a-z_]+(\.[a-z_]+)+$'),
    result text NOT NULL CHECK (result IN ('success', 'failure', 'denied')),
    ip inet,
    user_agent text,
    details jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(details) = 'object'),
    -- The key that made the entry, when a key and not a person did.
    api_key_id uuid REFERENCES admin.api_keys (id) ON DELETE SET NULL,
    -- The public id of the session that acted: the first 32 hex digits of SHA-256 over its token
    -- hash, as SESSION_ID_SQL computes it in the API. No foreign key, since sessions aren't keyed
    -- by it.
    session_id text CHECK (session_id ~ '^[0-9a-f]{32}$'),
    -- The account the action was done to, when that is another account.
    subject_user_id uuid REFERENCES admin.users (id) ON DELETE SET NULL
);
CREATE INDEX audit_log_user_id_occurred_at ON admin.audit_log (user_id, occurred_at DESC);
CREATE INDEX audit_log_occurred_at ON admin.audit_log (occurred_at DESC);
CREATE INDEX audit_log_api_key_id ON admin.audit_log (api_key_id) WHERE api_key_id IS NOT NULL;
CREATE INDEX audit_log_subject_user_id ON admin.audit_log (subject_user_id, id DESC)
    WHERE subject_user_id IS NOT NULL;
CREATE INDEX audit_log_session_id ON admin.audit_log (session_id) WHERE session_id IS NOT NULL;

CREATE TYPE admin.audit_review_status AS ENUM ('reported', 'flagged', 'acknowledged', 'resolved');

-- Reviews of audit log entries. Entries never change; acting on one adds a review row, and an
-- entry's review state is its latest review.
CREATE TABLE admin.audit_reviews (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    -- Only admin.prune_audit_log deletes log entries, and it deletes their reviews first, so a
    -- review never loses its entry.
    entry_id bigint NOT NULL REFERENCES admin.audit_log (id),
    status admin.audit_review_status NOT NULL,
    note text CHECK (char_length(btrim(note)) BETWEEN 1 AND 1000),
    reviewer_id uuid REFERENCES admin.users (id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_reviews_entry_id ON admin.audit_reviews (entry_id, id DESC);
-- One report per audit log entry. The API checks for an earlier report first, but two sent together
-- would both pass that check, so the database refuses the second.
CREATE UNIQUE INDEX audit_reviews_one_report ON admin.audit_reviews (entry_id)
    WHERE status = 'reported';

-- Retention: entries are kept for a year, then deleted with their reviews, since they hold IP
-- addresses and user agents. The API role can't delete from the log or its reviews, so the hourly
-- cron trigger calls this instead. It runs as its owner, and the age is fixed here rather than
-- passed in, so the role can't use it to remove anything newer. Deletes the oldest due entries,
-- at most batch_size of them (1 to 10000), and returns how many it deleted.
CREATE FUNCTION admin.prune_audit_log(batch_size integer) RETURNS integer
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog, pg_temp
AS
$$
DECLARE
    due bigint[];
    deleted integer;
BEGIN
    IF batch_size IS NULL OR batch_size NOT BETWEEN 1 AND 10000 THEN
        RAISE EXCEPTION 'batch_size must be between 1 and 10000, not %', batch_size
            USING ERRCODE = 'invalid_parameter_value';
    END IF;
    SELECT array_agg(id) INTO due
    FROM (
        SELECT id FROM admin.audit_log
        WHERE occurred_at < now() - interval '1 year'
        ORDER BY occurred_at, id
        LIMIT batch_size
    ) oldest;
    IF due IS NULL THEN
        RETURN 0;
    END IF;
    DELETE FROM admin.audit_reviews WHERE entry_id = ANY (due);
    DELETE FROM admin.audit_log WHERE id = ANY (due);
    GET DIAGNOSTICS deleted = ROW_COUNT;
    RETURN deleted;
END
$$;
REVOKE EXECUTE ON FUNCTION admin.prune_audit_log(integer) FROM PUBLIC;
-- endregion

-- region Analytics
-- Daily totals the hourly cron trigger rolls up from Cloudflare's analytics
-- (src/v2/analytics/rollup.ts in the API), so the admin panel's figures outlive Cloudflare's
-- retention: three months for the Analytics Engine events, about a month for zone traffic and R2
-- storage. Each run rewrites the days it covers, today's included, so a row keeps changing until
-- its day (UTC) is over. Only production traffic is rolled up. None of it is about a person: no
-- IP address, user agent or identifier is ever stored.

-- Events sent through @sedaia/analytics, by site, name and label ('' for none).
CREATE TABLE admin.analytics_events_daily (
    day date NOT NULL,
    site text NOT NULL CHECK (site ~ '^[a-z][a-z0-9-]{0,31}$'),
    name text NOT NULL CHECK (name ~ '^[a-z][a-z0-9._-]{0,47}$'),
    label text NOT NULL DEFAULT '' CHECK (char_length(label) <= 128),
    events bigint NOT NULL CHECK (events >= 0),
    -- The events' values added up; each counts 1 unless it was sent with a value.
    value double precision NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (day, site, name, label)
);

-- Visitors' HTML page requests by host, from the zones' HTTP analytics. views counts requests;
-- visits counts the ones that started a visit, arriving from another site or none.
CREATE TABLE admin.analytics_hosts_daily (
    day date NOT NULL,
    host text NOT NULL CHECK (char_length(host) BETWEEN 1 AND 253),
    views bigint NOT NULL CHECK (views >= 0),
    visits bigint NOT NULL CHECK (visits >= 0),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (day, host)
);

-- The same by path, for each day's busiest paths only (ANALYTICS_TOP_PATHS a zone in the API).
CREATE TABLE admin.analytics_pages_daily (
    day date NOT NULL,
    host text NOT NULL CHECK (char_length(host) BETWEEN 1 AND 253),
    path text NOT NULL CHECK (char_length(path) BETWEEN 1 AND 2048),
    views bigint NOT NULL CHECK (views >= 0),
    visits bigint NOT NULL CHECK (visits >= 0),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (day, host, path)
);

-- Each R2 bucket's size at its last reading of the day.
CREATE TABLE admin.analytics_storage_daily (
    day date NOT NULL,
    bucket text NOT NULL CHECK (char_length(bucket) BETWEEN 1 AND 128),
    payload_bytes bigint NOT NULL CHECK (payload_bytes >= 0),
    metadata_bytes bigint NOT NULL CHECK (metadata_bytes >= 0),
    objects bigint NOT NULL CHECK (objects >= 0),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (day, bucket)
);
-- endregion

-- region Role
-- The least-privilege role behind the HYPERDRIVE_ADMIN binding. In production, create
-- sedaia_admin_api before applying this, with SQL as the database owner or with
-- `neonctl roles create --name sedaia_admin_api --access read_only`, so Neon generates its
-- password and it never appears in the repository. Never create it in the Neon console or with
-- neonctl's default admin access: either makes it a member of neon_superuser, whose
-- pg_write_all_data would override the append-only grants below. Elsewhere (the local dev
-- database, a production copy) the role is created here without a login.
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'sedaia_admin_api') THEN
        CREATE ROLE sedaia_admin_api NOLOGIN;
    END IF;
END
$$;

-- The admin schema: accounts, sessions, invites, storage, CI keys, the audit log and analytics.
GRANT USAGE ON SCHEMA admin TO sedaia_admin_api;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA admin TO sedaia_admin_api;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA admin TO sedaia_admin_api;
-- The audit log and its reviews are append-only, apart from the year-old entries the cron
-- trigger prunes through admin.prune_audit_log.
REVOKE UPDATE, DELETE ON admin.audit_log, admin.audit_reviews FROM sedaia_admin_api;
GRANT EXECUTE ON FUNCTION admin.prune_audit_log(integer) TO sedaia_admin_api;
-- Admin tables and sequences created later by the same owner get the same grants.
ALTER DEFAULT PRIVILEGES IN SCHEMA admin
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO sedaia_admin_api;
ALTER DEFAULT PRIVILEGES IN SCHEMA admin
    GRANT USAGE ON SEQUENCES TO sedaia_admin_api;

-- The catalogs: editable tables, plus read-only branches and the public views. The public
-- HYPERDRIVE binding connects as the database owner, like the legacy catalogs, and needs no grant.
-- neonctl's read_only access grants SELECT on every table in public, now and later: clear that,
-- so the role keeps only the grants below.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM sedaia_admin_api;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM sedaia_admin_api;
GRANT USAGE ON SCHEMA public TO sedaia_admin_api;
GRANT SELECT, INSERT, UPDATE, DELETE ON
    project_renders, sacr_releases, sacr_artifacts, blender_development_artifacts, creation_renders,
    release_projects, release_branches, releases, release_builds, release_status_labels, release_listings,
    release_listing_versions
    TO sedaia_admin_api;
GRANT SELECT ON
    sacr_branches, blender_development_branches,
    render_catalog, sacr_download_catalog, blender_development_download_catalog,
    creation_render_catalog, release_catalog
    TO sedaia_admin_api;

-- The read-only role the backup Worker's pg_dump connects as. In production, create it before
-- applying this with `neonctl roles create --name sedaia_backup --access read_only`, so Neon
-- generates its password. Never create it in the Neon console or with admin access: either
-- makes it a member of neon_superuser, which can write. Elsewhere it is created here without
-- a login.
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'sedaia_backup') THEN
        CREATE ROLE sedaia_backup NOLOGIN;
    END IF;
END
$$;

-- It reads every table and sequence in both schemas, and writes none.
GRANT USAGE ON SCHEMA public, admin TO sedaia_backup;
GRANT SELECT ON ALL TABLES IN SCHEMA public, admin TO sedaia_backup;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public, admin TO sedaia_backup;
-- Also for tables and sequences created later, but only by the owner who ran this.
ALTER DEFAULT PRIVILEGES IN SCHEMA public, admin GRANT SELECT ON TABLES TO sedaia_backup;
ALTER DEFAULT PRIVILEGES IN SCHEMA public, admin GRANT SELECT ON SEQUENCES TO sedaia_backup;
-- endregion
