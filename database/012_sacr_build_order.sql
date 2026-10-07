-- Display Pack, Standard (including legacy default), Lite, then other builds.
-- Preserve display_order within each priority group.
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
