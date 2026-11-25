-- Row versions for the admin panel's optimistic locking: every PATCH and DELETE sends the
-- updated_at it last read and matches on it. The trigger bumps it on every update, so no
-- write path can forget to, including the display_order shifts.
CREATE FUNCTION set_updated_at() RETURNS trigger
    LANGUAGE plpgsql AS
$$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END
$$;

ALTER TABLE project_renders ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE sacr_releases ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE sacr_artifacts ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE blender_development_artifacts ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();

CREATE TRIGGER project_renders_updated_at BEFORE UPDATE ON project_renders
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER sacr_releases_updated_at BEFORE UPDATE ON sacr_releases
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER sacr_artifacts_updated_at BEFORE UPDATE ON sacr_artifacts
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER blender_development_artifacts_updated_at BEFORE UPDATE ON blender_development_artifacts
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Render base paths are /<year>/renders/<slug>/ (render-catalog.md). NOT VALID enforces it
-- for new and updated rows only, so a row still on an older path doesn't block this
-- migration. Once every row conforms:
--   ALTER TABLE project_renders VALIDATE CONSTRAINT project_renders_base_path_format;
ALTER TABLE project_renders DROP CONSTRAINT project_renders_base_path_format;
ALTER TABLE project_renders
    ADD CONSTRAINT project_renders_base_path_format
        CHECK (base_path ~ '^/[0-9]{4}/renders/[a-z0-9]+(-[a-z0-9]+)*/$') NOT VALID;

-- Display order: 0 is the newest, so inserting a new newest row shifts the rest by one.
-- Deferrable unique constraints let a transaction SET CONSTRAINTS ... DEFERRED for the
-- shift. Postgres can't make an existing unique constraint deferrable, and the generated
-- names differ between databases, so find each one by its columns and recreate it.
DO $$
DECLARE
    target record;
    existing text;
BEGIN
    FOR target IN
        SELECT *
        FROM (VALUES
            ('sacr_releases', 'sacr_releases_display_order_key',
             ARRAY['branch_key', 'display_order']),
            ('sacr_artifacts', 'sacr_artifacts_display_order_key',
             ARRAY['branch_key', 'version', 'display_order']),
            ('blender_development_artifacts', 'blender_development_artifacts_display_order_key',
             ARRAY['branch_key', 'major_key', 'display_order'])
        ) AS t (table_name, constraint_name, columns)
    LOOP
        SELECT c.conname INTO existing
        FROM pg_constraint c
        WHERE c.conrelid = target.table_name::regclass
          AND c.contype = 'u'
          AND (SELECT array_agg(a.attname::text ORDER BY k.ordinality)
               FROM unnest(c.conkey) WITH ORDINALITY AS k (attnum, ordinality)
               JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum)
              = target.columns;
        IF existing IS NULL THEN
            RAISE EXCEPTION 'No unique constraint on %(%)',
                target.table_name, array_to_string(target.columns, ', ');
        END IF;
        EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', target.table_name, existing);
        EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I UNIQUE (%s) DEFERRABLE INITIALLY IMMEDIATE',
                       target.table_name, target.constraint_name,
                       (SELECT string_agg(quote_ident(col), ', ') FROM unnest(target.columns) AS col));
    END LOOP;
END
$$;

-- SACR versions carry their channel's prefix: R for release, B for beta, C for canary.
ALTER TABLE sacr_releases
    ADD CONSTRAINT sacr_releases_version_format
        CHECK (version ~ '^[RBC][0-9]+\.[0-9]+\.[0-9]+$'),
    ADD CONSTRAINT sacr_releases_version_branch
        CHECK (left(version, 1) = CASE branch_key
                                      WHEN 'release' THEN 'R'
                                      WHEN 'beta' THEN 'B'
                                      WHEN 'canary' THEN 'C'
                                  END);
