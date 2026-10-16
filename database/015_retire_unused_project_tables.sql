-- 002 created these former JSON import tables. The current public catalogs use
-- sacr_artifacts, blender_development_artifacts, and their download views.
-- Refuse to discard any legacy rows until an operator has reviewed them.
DO $$
DECLARE
    table_name TEXT;
    has_rows BOOLEAN;
BEGIN
    FOREACH table_name IN ARRAY ARRAY[
        'project_blender_development_artifacts',
        'project_code_cards',
        'project_sacr_artifacts'
    ] LOOP
        IF to_regclass(format('public.%I', table_name)) IS NOT NULL THEN
            EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I)', table_name)
                INTO has_rows;
            IF has_rows THEN
                RAISE EXCEPTION 'Cannot retire nonempty legacy table %', table_name;
            END IF;
        END IF;
    END LOOP;
END $$;

DROP TABLE IF EXISTS project_blender_development_artifacts;
DROP TABLE IF EXISTS project_code_cards;
DROP TABLE IF EXISTS project_sacr_artifacts;
