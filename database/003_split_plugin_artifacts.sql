-- Run once against databases created with the shared project_addon_artifacts table.
-- Run the statements in a transaction and verify product counts before committing.

CREATE TABLE IF NOT EXISTS project_blender_development_artifacts
    (LIKE project_addon_artifacts INCLUDING ALL);

CREATE TABLE IF NOT EXISTS project_sakura_rig_interface_artifacts
    (LIKE project_addon_artifacts INCLUDING ALL);

INSERT INTO project_blender_development_artifacts
SELECT addon_key,
       CASE WHEN branch_key = 'dev' THEN 'development' ELSE branch_key END,
       version_key, build_key, addon_order, branch_order, version_order, build_order,
       addon_data, branch_data, version_data, build_data, source_artifact_path,
       published_artifact_path, source_sha256, imported_at
FROM project_addon_artifacts
WHERE addon_key = 'BlenderDevelopment'
ON CONFLICT (addon_key, branch_key, version_key, build_key) DO NOTHING;

INSERT INTO project_sakura_rig_interface_artifacts
SELECT addon_key,
       CASE WHEN branch_key = 'dev' THEN 'development' ELSE branch_key END,
       version_key, build_key, addon_order, branch_order, version_order, build_order,
       addon_data, branch_data, version_data, build_data, source_artifact_path,
       published_artifact_path, source_sha256, imported_at
FROM project_addon_artifacts
WHERE addon_key = 'SakuraRigUtilities'
ON CONFLICT (addon_key, branch_key, version_key, build_key) DO NOTHING;

DO $$
BEGIN
    IF (SELECT count(*) FROM project_addon_artifacts) !=
       (SELECT count(*) FROM project_blender_development_artifacts) +
       (SELECT count(*) FROM project_sakura_rig_interface_artifacts)
    THEN
        RAISE EXCEPTION 'Plugin artifact row count mismatch';
    END IF;
    IF EXISTS (
        WITH migrated AS (
            SELECT * FROM project_blender_development_artifacts
            UNION ALL
            SELECT * FROM project_sakura_rig_interface_artifacts
        )
        SELECT 1
        FROM project_addon_artifacts AS old
        LEFT JOIN migrated AS new
          ON new.addon_key = old.addon_key
         AND new.branch_key = CASE WHEN old.branch_key = 'dev' THEN 'development' ELSE old.branch_key END
         AND new.version_key = old.version_key
         AND new.build_key = old.build_key
        WHERE new.addon_key IS NULL
           OR to_jsonb(old) - 'branch_key' IS DISTINCT FROM to_jsonb(new) - 'branch_key'
    ) THEN
        RAISE EXCEPTION 'Plugin artifact data mismatch';
    END IF;
END $$;

DROP TABLE project_addon_artifacts;
