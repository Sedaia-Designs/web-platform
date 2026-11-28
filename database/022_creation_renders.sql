-- Render catalog for the /v2 API and the admin render editor. It sits beside the legacy
-- project_renders table and render_catalog view, which /v1 keeps reading until cutover.
-- Rows are seeded separately (database/dev/creation_renders_seed.py), not by a migration.
--
-- A render is unpublished while publish_date is empty: its files live in R2 staging under
-- its id, so base_path stays empty until it is published to /<year>/renders/<slug>/. The
-- year and slug checks pass while either value is empty.
CREATE TABLE creation_renders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug TEXT NOT NULL,
    display_name TEXT NOT NULL,
    publish_date DATE,
    base_path TEXT,
    original_image TEXT NOT NULL,
    description TEXT NOT NULL,
    image_width INTEGER NOT NULL,
    image_height INTEGER NOT NULL,
    image_alt TEXT,
    tags TEXT[] NOT NULL DEFAULT '{}',
    upload_timestamp TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    hidden BOOLEAN NOT NULL DEFAULT FALSE,
    mature BOOLEAN NOT NULL DEFAULT FALSE,
    CONSTRAINT creation_renders_base_path_key UNIQUE (base_path),
    CONSTRAINT creation_renders_slug_format CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    CONSTRAINT creation_renders_base_path_format
        CHECK (base_path ~ '^/[0-9]{4}/renders/[a-z0-9]+(-[a-z0-9]+)*/$'),
    CONSTRAINT creation_renders_original_image_format
        CHECK (original_image ~ '^[a-z0-9]+(-[a-z0-9]+)*\.(avif|png|jpe?g|webp)$'),
    CONSTRAINT creation_renders_image_size CHECK (image_width > 0 AND image_height > 0),
    CONSTRAINT creation_renders_tags_format
        CHECK (array_position(tags, NULL) IS NULL AND tags::TEXT = lower(tags::TEXT)),
    CONSTRAINT creation_renders_path_year
        CHECK (split_part(base_path, '/', 2) = EXTRACT(YEAR FROM publish_date)::TEXT),
    CONSTRAINT creation_renders_path_slug CHECK (base_path LIKE '%/' || slug || '/'),
    CONSTRAINT creation_renders_published_path
        CHECK (publish_date IS NULL OR base_path IS NOT NULL)
);

CREATE INDEX creation_renders_publish_order_idx
    ON creation_renders (publish_date DESC, slug)
    WHERE publish_date IS NOT NULL AND NOT hidden;

CREATE TRIGGER creation_renders_updated_at BEFORE UPDATE ON creation_renders
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Public catalog: a future publish date schedules a render, so the view filters on
-- CURRENT_DATE, which the partial index above cannot.
CREATE VIEW creation_render_catalog AS
SELECT COALESCE(
    jsonb_agg(
        jsonb_build_object(
            'id', r.id,
            'slug', r.slug,
            'displayName', r.display_name,
            'publishDate', r.publish_date,
            'basePath', r.base_path,
            'originalImage', r.original_image,
            'imagePath', r.base_path || r.original_image,
            'imageWidth', r.image_width,
            'imageHeight', r.image_height,
            'imageAlt', COALESCE(r.image_alt, r.display_name),
            'description', r.description,
            'tags', r.tags,
            'mature', r.mature,
            'uploadTimestamp', r.upload_timestamp
        ) ORDER BY r.publish_date DESC, r.slug
    ),
    '[]'::jsonb
) AS data
FROM creation_renders r
WHERE r.publish_date <= CURRENT_DATE AND NOT r.hidden;
