-- Copies the legacy SACR and Blender Development catalogs into the release tables from
-- 016_admin_panel.sql, reading the legacy tables in the same database. Apply it with your
-- own database tool after 016; releases_seed_check.sql then compares the two.
--
-- Every insert skips rows that already exist, so it is safe to rerun: it adds what's missing and
-- never overwrites a row, including one edited in the admin panel since.
--
-- - Versions lose their branch prefix (R7.4.1 becomes 7.4.1 on release).
-- - A release without a date stays public: it gets the project's earliest known date as its
--   publish_date and is marked undated, so the catalog shows no date, as /v1 does.
-- - SACR's changelog object becomes one Markdown document, a ## heading over each entry, in the
--   order of the project's changelog presets, then Notes, then any other title alphabetically.
--   changelog_ref is not carried over.
-- - Licenses use the SPDX identifier Blender's extension manifest requires: SACR releases get
--   GPL-3.0-or-later (its legacy table has no license column), and Blender Development's
--   GNU/GPL V3 becomes GPL-3.0-or-later. Any other license is copied as it is.
-- - Builds keep the legacy view's order: Pack, Standard (or default), Lite, then the rest.
-- - Every build is published at its existing cdn_path, with its size and hash.
-- - Each branch's highest version gets Latest, unless the branch already has one.
-- - SACR's Rig UI (the Sakura_Rig_GUI listing, set per release) is 3.1.0 for release-branch
--   versions 7.2.0 through 7.4.1, and 4.0.0-alpha.1 for every version from 7.5 up on any branch.
--   Other releases get no row. A version set by hand later is kept.
BEGIN;

INSERT INTO releases (project_id, branch_key, version, product_name, publish_date, undated,
                      license_name, requires_version, requires_version_basis, changelog_md)
SELECT p.id,
       r.branch_key,
       substr(r.version, 2),
       NULLIF(r.product_name, p.name),
       COALESCE(r.release_date, (SELECT min(release_date) FROM sacr_releases)),
       r.release_date IS NULL,
       'GPL-3.0-or-later',
       r.blender_version,
       r.blender_version_basis,
       COALESCE((
           SELECT string_agg('## ' || c.key || E'\n\n' || btrim(c.value, E' \t\r\n'), E'\n\n'
                             ORDER BY COALESCE(array_position(p.changelog_presets || 'Notes'::TEXT, c.key), 1000),
                                      c.key)
           FROM jsonb_each_text(r.changelog) c
       ), '')
FROM sacr_releases r
JOIN release_projects p ON p.slug = 'sakura-character-rig'
ON CONFLICT (project_id, branch_key, version) DO NOTHING;

INSERT INTO release_builds (release_id, build_key, label, notes, file_name, size_bytes, sha256,
                            content_type, uploaded_at, cdn_path, published_at, display_order)
SELECT n.id,
       a.build_key,
       a.label,
       a.notes,
       a.file_name,
       a.size_bytes,
       a.sha256,
       CASE WHEN a.file_name ILIKE '%.zip' THEN 'application/zip' ELSE 'application/octet-stream' END,
       now(),
       a.cdn_path,
       now(),
       row_number() OVER (
           PARTITION BY a.branch_key, a.version
           ORDER BY CASE lower(a.build_key)
                        WHEN 'pack' THEN 0
                        WHEN 'standard' THEN 1
                        WHEN 'default' THEN 1
                        WHEN 'lite' THEN 2
                        ELSE 3
                    END,
                    a.display_order
       ) - 1
FROM sacr_artifacts a
JOIN release_projects p ON p.slug = 'sakura-character-rig'
JOIN releases n ON n.project_id = p.id AND n.branch_key = a.branch_key AND n.version = substr(a.version, 2)
ON CONFLICT (release_id, build_key) DO NOTHING;

INSERT INTO releases (project_id, branch_key, version, publish_date, undated, license_name, notes_md)
SELECT p.id,
       a.branch_key,
       a.version,
       COALESCE(a.release_date, (SELECT min(release_date) FROM blender_development_artifacts)),
       a.release_date IS NULL,
       CASE WHEN a.license_name = 'GNU/GPL V3' THEN 'GPL-3.0-or-later' ELSE a.license_name END,
       COALESCE(btrim(a.notes, E' \t\r\n'), '')
FROM blender_development_artifacts a
JOIN release_projects p ON p.slug = 'blender-development'
ON CONFLICT (project_id, branch_key, version) DO NOTHING;

INSERT INTO release_builds (release_id, build_key, label, file_name, size_bytes, sha256,
                            content_type, uploaded_at, cdn_path, published_at, display_order)
SELECT n.id,
       'bundle',
       'Bundle',
       a.file_name,
       a.size_bytes,
       a.sha256,
       CASE WHEN a.file_name ILIKE '%.zip' THEN 'application/zip' ELSE 'application/octet-stream' END,
       now(),
       a.cdn_path,
       now(),
       0
FROM blender_development_artifacts a
JOIN release_projects p ON p.slug = 'blender-development'
JOIN releases n ON n.project_id = p.id AND n.branch_key = a.branch_key AND n.version = a.version
ON CONFLICT (release_id, build_key) DO NOTHING;

INSERT INTO release_status_labels (release_id, project_id, branch_key, label)
SELECT DISTINCT ON (r.project_id, r.branch_key) r.id, r.project_id, r.branch_key, 'latest'
FROM releases r
JOIN release_projects p ON p.id = r.project_id
WHERE p.slug IN ('sakura-character-rig', 'blender-development')
  AND r.publish_date <= catalog_today()
  AND NOT r.hidden
  AND r.delete_after IS NULL
  AND NOT EXISTS (
      SELECT FROM release_status_labels l
      WHERE l.project_id = r.project_id AND l.branch_key = r.branch_key AND l.label = 'latest'
  )
ORDER BY r.project_id, r.branch_key, r.version_sort DESC
ON CONFLICT DO NOTHING;

-- Compared as integer arrays, so 7.10 sorts after 7.5. '{7,4,1}' matches 7.4.1 and 7.4.1-rc.1 alike.
INSERT INTO release_listing_versions (release_id, listing_id, project_id, version)
SELECT r.id,
       l.id,
       r.project_id,
       CASE WHEN r.branch_key = 'release' AND v >= '{7,2,0}' AND v <= '{7,4,1}' THEN '3.1.0'
            ELSE '4.0.0-alpha.1'
       END
FROM releases r
JOIN release_projects p ON p.id = r.project_id AND p.slug = 'sakura-character-rig'
JOIN release_listings l ON l.project_id = p.id
                       AND l.platform = 'blender-extensions'
                       AND l.identity = 'Sakura_Rig_GUI'
                       AND l.per_release_versions
CROSS JOIN LATERAL (SELECT string_to_array(split_part(r.version, '-', 1), '.')::INT[] AS v) c
WHERE v >= '{7,5}' OR (r.branch_key = 'release' AND v >= '{7,2,0}' AND v <= '{7,4,1}')
ON CONFLICT (release_id, listing_id) DO NOTHING;

COMMIT;
