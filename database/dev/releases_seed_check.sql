-- Compares the release tables with the legacy SACR and Blender Development tables after
-- releases_seed.sql. Read-only. Each query lists differences, so every one should return no rows
-- except the last, which shows each branch's Latest release.
--
-- Changelog documents are split back into the legacy object on their ## headings, which is how
-- the /v1 cutover will rebuild it.

-- SACR releases: fields and changelog.
WITH legacy AS (
    SELECT r.branch_key, substr(r.version, 2) AS version, r.product_name, r.release_date,
           r.blender_version, r.blender_version_basis,
           COALESCE((SELECT jsonb_object_agg(c.key, btrim(c.value, E' \t\r\n'))
                     FROM jsonb_each_text(r.changelog) c), '{}') AS changelog
    FROM sacr_releases r
), new AS (
    SELECT n.branch_key, n.version, COALESCE(n.product_name, p.name),
           CASE WHEN NOT n.undated THEN n.publish_date END,
           n.requires_version, n.requires_version_basis,
           COALESCE((SELECT jsonb_object_agg(split_part(s, E'\n', 1), substr(s, strpos(s, E'\n\n') + 2))
                     FROM regexp_split_to_table(n.changelog_md, E'(^|\n\n)## ') s
                     WHERE s <> ''), '{}')
    FROM releases n
    JOIN release_projects p ON p.id = n.project_id
    WHERE p.slug = 'sakura-character-rig'
)
SELECT 'SACR release only in legacy' AS difference, * FROM (TABLE legacy EXCEPT TABLE new) x
UNION ALL
SELECT 'SACR release only in new', * FROM (TABLE new EXCEPT TABLE legacy) y;

-- SACR builds, with their position in the legacy view's order.
WITH legacy AS (
    SELECT a.branch_key, substr(a.version, 2) AS version, a.build_key, a.label, a.notes, a.file_name,
           a.cdn_path, a.size_bytes, a.sha256,
           row_number() OVER (
               PARTITION BY a.branch_key, a.version
               ORDER BY CASE lower(a.build_key)
                            WHEN 'pack' THEN 0 WHEN 'standard' THEN 1 WHEN 'default' THEN 1
                            WHEN 'lite' THEN 2 ELSE 3
                        END,
                        a.display_order
           ) - 1 AS position
    FROM sacr_artifacts a
), new AS (
    SELECT n.branch_key, n.version, b.build_key, b.label, b.notes, b.file_name,
           b.cdn_path, b.size_bytes, b.sha256, b.display_order::BIGINT
    FROM release_builds b
    JOIN releases n ON n.id = b.release_id
    JOIN release_projects p ON p.id = n.project_id
    WHERE p.slug = 'sakura-character-rig' AND b.published_at IS NOT NULL
)
SELECT 'SACR build only in legacy' AS difference, * FROM (TABLE legacy EXCEPT TABLE new) x
UNION ALL
SELECT 'SACR build only in new', * FROM (TABLE new EXCEPT TABLE legacy) y;

-- Blender Development: one release and one build per legacy artifact.
WITH legacy AS (
    SELECT a.branch_key, a.major_key, a.version, a.release_date, COALESCE(btrim(a.notes, E' \t\r\n'), ''),
           CASE WHEN a.license_name = 'GNU/GPL V3' THEN 'GPL-3.0-or-later' ELSE a.license_name END,
           a.file_name, a.cdn_path, a.size_bytes, a.sha256
    FROM blender_development_artifacts a
), new AS (
    SELECT n.branch_key, br.prefix || n.major, n.version,
           CASE WHEN NOT n.undated THEN n.publish_date END, n.notes_md,
           n.license_name, b.file_name, b.cdn_path, b.size_bytes, b.sha256
    FROM releases n
    JOIN release_projects p ON p.id = n.project_id
    JOIN release_branches br ON br.project_id = n.project_id AND br.branch_key = n.branch_key
    JOIN release_builds b ON b.release_id = n.id
    WHERE p.slug = 'blender-development'
)
SELECT 'Blender Development only in legacy' AS difference, * FROM (TABLE legacy EXCEPT TABLE new) x
UNION ALL
SELECT 'Blender Development only in new', * FROM (TABLE new EXCEPT TABLE legacy) y;

-- Release order: the legacy display_order against version order, per branch.
WITH legacy AS (
    SELECT 'sakura-character-rig' AS project, branch_key, substr(version, 2) AS version,
           row_number() OVER (PARTITION BY branch_key ORDER BY display_order) AS legacy_position
    FROM sacr_releases
    UNION ALL
    SELECT 'blender-development', branch_key, version,
           row_number() OVER (PARTITION BY branch_key ORDER BY substring(major_key FROM 2)::INTEGER DESC, display_order)
    FROM blender_development_artifacts
), new AS (
    SELECT p.slug AS project, n.branch_key, n.version,
           row_number() OVER (PARTITION BY p.slug, n.branch_key ORDER BY n.version_sort DESC) AS new_position
    FROM releases n
    JOIN release_projects p ON p.id = n.project_id
)
SELECT 'order differs' AS difference, legacy.*, new.new_position
FROM legacy
JOIN new USING (project, branch_key, version)
WHERE legacy.legacy_position <> new.new_position;

-- Sakura_Rig_GUI versions: the mapping releases_seed.sql records, against the rows for that listing.
-- A 7.5+ release whose version is later set by hand (alpha 2, 3) shows here too; that difference is expected.
WITH listing AS (
    SELECT l.id, l.project_id
    FROM release_listings l
    JOIN release_projects p ON p.id = l.project_id
    WHERE p.slug = 'sakura-character-rig' AND l.platform = 'blender-extensions'
      AND l.identity = 'Sakura_Rig_GUI' AND l.per_release_versions
), expected AS (
    SELECT r.id AS release_id, l.id AS listing_id,
           CASE WHEN r.branch_key = 'release' AND c.v >= '{7,2,0}' AND c.v <= '{7,4,1}' THEN '3.1.0'
                ELSE '4.0.0-alpha.1'
           END AS version
    FROM releases r
    JOIN listing l ON l.project_id = r.project_id
    CROSS JOIN LATERAL (SELECT string_to_array(split_part(r.version, '-', 1), '.')::INT[] AS v) c
    WHERE c.v >= '{7,5}' OR (r.branch_key = 'release' AND c.v >= '{7,2,0}' AND c.v <= '{7,4,1}')
), actual AS (
    SELECT v.release_id, v.listing_id, v.version
    FROM release_listing_versions v
    JOIN listing l ON l.id = v.listing_id
)
SELECT 'Rig UI version only in seed map' AS difference, r.branch_key, r.version, x.version AS rig_version
FROM (TABLE expected EXCEPT TABLE actual) x
JOIN releases r ON r.id = x.release_id
UNION ALL
SELECT 'Rig UI version only in new', r.branch_key, r.version, y.version
FROM (TABLE actual EXCEPT TABLE expected) y
JOIN releases r ON r.id = y.release_id;

-- Latest per branch (expect one row per branch: R7.4.1, B7.5.0, C7.2.0, 1.0.0-beta.3, 0.10.0-SNAPSHOT).
SELECT p.slug, l.branch_key, br.prefix || r.version AS latest
FROM release_status_labels l
JOIN releases r ON r.id = l.release_id
JOIN release_projects p ON p.id = l.project_id
JOIN release_branches br ON br.project_id = l.project_id AND br.branch_key = l.branch_key
WHERE l.label = 'latest'
ORDER BY p.slug, br.display_order;
