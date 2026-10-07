-- Public Blender Development catalog. Each version has one downloadable artifact.
-- Apply 007_blender_development_catalog_seed.sql after this file.
CREATE TABLE IF NOT EXISTS blender_development_branches (
    branch_key TEXT PRIMARY KEY CHECK (branch_key IN ('beta', 'canary')),
    description TEXT NOT NULL,
    display_order SMALLINT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS blender_development_artifacts (
    branch_key TEXT NOT NULL REFERENCES blender_development_branches(branch_key),
    major_key TEXT NOT NULL,
    version TEXT NOT NULL,
    release_date DATE,
    size_label TEXT,
    notes TEXT,
    license_name TEXT,
    file_name TEXT NOT NULL,
    cdn_path TEXT NOT NULL UNIQUE,
    size_bytes BIGINT NOT NULL CHECK (size_bytes > 0),
    sha256 CHAR(64) NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    display_order INTEGER NOT NULL,
    PRIMARY KEY (branch_key, version),
    UNIQUE (branch_key, major_key, display_order),
    CHECK (major_key ~ '^[BC][0-9]+$'),
    CHECK ((branch_key = 'beta' AND left(major_key, 1) = 'B') OR
           (branch_key = 'canary' AND left(major_key, 1) = 'C')),
    CONSTRAINT blender_development_artifacts_cdn_prefix_check CHECK (cdn_path LIKE 'jetbrains/blender-pycharm/' ||
          branch_key || '/' || major_key || '/%'),
    CHECK (file_name = split_part(cdn_path, '/', array_length(string_to_array(cdn_path, '/'), 1)))
);

-- The JSON shape matches the public API's branch/major/artifact catalog.
CREATE OR REPLACE VIEW blender_development_download_catalog AS
SELECT jsonb_build_object(
    'name', 'Blender Development',
    'branches', COALESCE(jsonb_object_agg(b.branch_key, COALESCE((
        SELECT jsonb_object_agg(m.major_key, COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'version', a.version,
                'fileName', a.file_name,
                'path', a.cdn_path,
                'date', to_char(a.release_date, 'MM/DD/YYYY'),
                'size', a.size_label,
                'sizeBytes', a.size_bytes,
                'sha256', a.sha256,
                'notes', a.notes,
                'license', a.license_name,
                'branch', a.branch_key,
                'major', a.major_key
            ) ORDER BY a.display_order)
            FROM blender_development_artifacts a
            WHERE a.branch_key = b.branch_key AND a.major_key = m.major_key
        ), '[]'::jsonb))
        FROM (SELECT DISTINCT major_key FROM blender_development_artifacts
              WHERE branch_key = b.branch_key) m
    ), '{}'::jsonb) ORDER BY b.display_order), '{}'::jsonb)
) AS data
FROM blender_development_branches b;
