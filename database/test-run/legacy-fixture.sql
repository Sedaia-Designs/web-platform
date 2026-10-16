-- Disposable fixture for the former shared add-on artifact table.
-- Apply only after 001 and 002 on a local test database.
CREATE TABLE project_addon_artifacts
    (LIKE project_blender_development_artifacts INCLUDING ALL);

INSERT INTO project_addon_artifacts
    (addon_key, branch_key, version_key, build_key, addon_order,
     branch_order, version_order, build_order, addon_data, branch_data,
     version_data, build_data, source_artifact_path,
     published_artifact_path, source_sha256)
VALUES
    ('BlenderDevelopment', 'dev', 'v1', 'default', 0,
     0, 0, 0, '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, '{}'::jsonb,
     'old/blender.zip', NULL, repeat('a', 64)),
    ('SakuraRigUtilities', 'dev', 'v1', 'default', 1,
     0, 0, 0, '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, '{}'::jsonb,
     'old/sakura.zip', NULL, repeat('b', 64));
