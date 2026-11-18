-- Keep program-prefixed paths in the catalog; the API adds /downloads/.
DO $migration$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'blender_development_artifacts'::regclass
          AND conname = 'blender_development_artifacts_check1'
    ) THEN
        ALTER TABLE blender_development_artifacts
        DROP CONSTRAINT blender_development_artifacts_check1;
    END IF;

    UPDATE sacr_artifacts
    SET cdn_path = 'blender/' || cdn_path
    WHERE cdn_path LIKE 'sakura-character-rig/%';

    UPDATE blender_development_artifacts
    SET cdn_path = substr(cdn_path, length('downloads/') + 1)
    WHERE cdn_path LIKE 'downloads/jetbrains/blender-pycharm/%';

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'sacr_artifacts'::regclass
          AND conname = 'sacr_artifacts_cdn_prefix_check'
    ) THEN
        ALTER TABLE sacr_artifacts
        ADD CONSTRAINT sacr_artifacts_cdn_prefix_check
        CHECK (cdn_path LIKE 'blender/sakura-character-rig/%');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'blender_development_artifacts'::regclass
          AND conname = 'blender_development_artifacts_cdn_prefix_check'
    ) THEN
        ALTER TABLE blender_development_artifacts
        ADD CONSTRAINT blender_development_artifacts_cdn_prefix_check
        CHECK (cdn_path LIKE 'jetbrains/blender-pycharm/' || branch_key || '/' || major_key || '/%');
    END IF;
END
$migration$;
