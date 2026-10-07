-- PostgreSQL schema for the SACR download catalog. Apply
-- 005_sacr_catalog_seed.sql after this file to load the published artifacts.
-- Dates and changelog sections are absent for prerelease archives unless the
-- changelog explicitly identifies that build.
CREATE TABLE IF NOT EXISTS sacr_branches (
    branch_key TEXT PRIMARY KEY CHECK (branch_key IN ('release', 'beta', 'canary')),
    description TEXT NOT NULL,
    display_order SMALLINT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS sacr_releases (
    branch_key TEXT NOT NULL REFERENCES sacr_branches(branch_key),
    version TEXT NOT NULL,
    product_name TEXT NOT NULL DEFAULT 'Sakura Character Rig',
    release_date DATE,
    blender_version TEXT,
    blender_version_basis TEXT CHECK (blender_version_basis IN ('stated', 'current at release')),
    changelog_ref TEXT,
    changelog JSONB,
    display_order INTEGER NOT NULL,
    PRIMARY KEY (branch_key, version),
    UNIQUE (branch_key, display_order),
    CHECK ((blender_version IS NULL) = (blender_version_basis IS NULL))
);

CREATE TABLE IF NOT EXISTS sacr_artifacts (
    branch_key TEXT NOT NULL,
    version TEXT NOT NULL,
    build_key TEXT NOT NULL,
    label TEXT NOT NULL,
    notes TEXT,
    file_name TEXT NOT NULL,
    cdn_path TEXT NOT NULL UNIQUE,
    size_bytes BIGINT NOT NULL CHECK (size_bytes > 0),
    sha256 CHAR(64) NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    display_order INTEGER NOT NULL,
    PRIMARY KEY (branch_key, version, build_key),
    FOREIGN KEY (branch_key, version) REFERENCES sacr_releases(branch_key, version),
    UNIQUE (branch_key, version, display_order),
    CONSTRAINT sacr_artifacts_cdn_prefix_check CHECK (cdn_path LIKE 'blender/sakura-character-rig/%'),
    CHECK (file_name = split_part(cdn_path, '/', array_length(string_to_array(cdn_path, '/'), 1)))
);

-- Ordered page payload matching the production JSON's branch/version/build shape.
-- sizeBytes is authoritative; clients can format it for display.
CREATE OR REPLACE VIEW sacr_download_catalog AS
SELECT jsonb_build_object(
    'name', 'Sakura Character Rig',
    'software', 'Blender',
    'branches', COALESCE(jsonb_object_agg(b.branch_key, jsonb_build_object(
        'description', b.description,
        'versions', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'version', r.version,
                'date', r.release_date,
                'blenderVersion', r.blender_version,
                'blenderVersionBasis', r.blender_version_basis,
                'changelogRef', r.changelog_ref,
                'changelog', r.changelog,
                'builds', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'buildKey', a.build_key,
                        'label', a.label,
                        'fileName', a.file_name,
                        'path', a.cdn_path,
                        'sizeBytes', a.size_bytes,
                        'sha256', a.sha256,
                        'notes', a.notes
                    ) ORDER BY
                        CASE lower(a.build_key)
                            WHEN 'pack' THEN 0
                            WHEN 'standard' THEN 1
                            WHEN 'default' THEN 1
                            WHEN 'lite' THEN 2
                            ELSE 3
                        END,
                        a.display_order)
                    FROM sacr_artifacts a
                    WHERE a.branch_key = r.branch_key AND a.version = r.version
                ), '[]'::jsonb)
            ) ORDER BY r.display_order)
            FROM sacr_releases r WHERE r.branch_key = b.branch_key
        ), '[]'::jsonb)
    ) ORDER BY b.display_order), '{}'::jsonb)
) AS data
FROM sacr_branches b;
