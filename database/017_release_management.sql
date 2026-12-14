-- Release management for downloadable projects (Sakura Character Rig, Blender Development and
-- later apps), edited through /v2/admin/releases. These tables sit beside the legacy sacr_* and
-- blender_development_* tables, which /v1 keeps reading until its catalogs are re-pointed here.
-- Legacy rows are copied in separately (database/dev/releases_seed.py), not by a migration.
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

-- A build's presigned upload declares its file's SHA-256 when it starts; finishing it compares the
-- uploaded object against that. The storage panel's uploads leave it empty.
ALTER TABLE admin.storage_uploads
    ADD COLUMN sha256 char(64) CHECK (sha256 ~ '^[0-9a-f]{64}$');

-- Finishing or restarting an upload looks it up by its object.
CREATE INDEX storage_uploads_object ON admin.storage_uploads (bucket, key);

-- 002's Rig UI import table, which 015 left in place. The Rig UI now ships inside SACR releases,
-- its version recorded per release in release_listing_versions, so the table and its rows go.
DROP TABLE IF EXISTS project_sakura_rig_interface_artifacts;

-- The admin API edits the tables and reads the view. The public HYPERDRIVE binding connects as
-- the database owner, like the legacy catalogs, and needs no grant.
GRANT SELECT, INSERT, UPDATE, DELETE ON
    release_projects, release_branches, releases, release_builds, release_status_labels, release_listings,
    release_listing_versions
    TO sedaia_admin_api;
GRANT SELECT ON release_catalog TO sedaia_admin_api;
