-- Replace the legacy render import table. Render metadata has already been
-- converted to the format documented in New Render Format/Organization.md.
DROP TABLE IF EXISTS project_renders;

CREATE TABLE project_renders (
    slug TEXT NOT NULL,
    display_name TEXT NOT NULL,
    publish_date DATE NOT NULL,
    base_path TEXT PRIMARY KEY,
    original_image TEXT NOT NULL,
    description TEXT NOT NULL,
    tags JSONB NOT NULL CHECK (jsonb_typeof(tags) = 'array'),
    upload_timestamp TIMESTAMPTZ NOT NULL,
    content_hash CHAR(64) NOT NULL,
    CONSTRAINT project_renders_slug_format CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    CONSTRAINT project_renders_base_path_format CHECK (base_path ~ '^/[0-9]{4}/([a-z0-9]+(-[a-z0-9]+)*/)*$'),
    CONSTRAINT project_renders_original_image_format CHECK (original_image ~ '^[a-z0-9]+(-[a-z0-9]+)*\.[a-z0-9]+$'),
    CONSTRAINT project_renders_content_hash_format CHECK (content_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT project_renders_path_year CHECK (split_part(base_path, '/', 2) = EXTRACT(YEAR FROM publish_date)::TEXT),
    CONSTRAINT project_renders_path_slug CHECK (split_part(trim(trailing '/' FROM base_path), '/', array_length(string_to_array(trim(trailing '/' FROM base_path), '/'), 1)) = slug)
);

CREATE INDEX project_renders_publish_order_idx
    ON project_renders (publish_date DESC, slug);
