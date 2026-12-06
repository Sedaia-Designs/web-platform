# The Render Editing Deshboard

> **Archived 2026-12-05.** The original design for `creation_renders`. The schema and migration steps 1–3 are built (the migrations it numbers `021`/`022` were combined into `016_admin_panel.sql`). Step 4, the cutover, is tracked in `Render Panel Issues.md` in the scratchbook root.

The Render editing dashboard is a dedicated tool where I can upload and manage my various renders as I make them. Currently, Renders are added manually, this tool aims to fix that.

## The Current Schema

The current Render Schema is as follows:

```pgsql
CREATE TABLE project_renders (
    slug TEXT NOT NULL CONSTRAINT project_renders_slug_format CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::TEXT),
    display_name TEXT NOT NULL,
    publish_date DATE NOT NULL,
    base_path TEXT NOT NULL PRIMARY KEY CONSTRAINT project_renders_base_path_format CHECK (base_path ~ '^/[0-9]{4}/([a-z0-9]+(-[a-z0-9]+)*/)*$'::TEXT),
    original_image TEXT NOT NULL CONSTRAINT project_renders_original_image_format CHECK (original_image ~ '^[a-z0-9]+(-[a-z0-9]+)*\.[a-z0-9]+$'::TEXT),
    description TEXT NOT NULL,
    tags JSONB NOT NULL CONSTRAINT project_renders_tags_check CHECK (jsonb_typeof(tags) = 'array'::TEXT),
    upload_timestamp TIMESTAMP WITH TIME ZONE NOT NULL,
    content_hash CHAR(64) NOT NULL CONSTRAINT project_renders_content_hash_format CHECK (content_hash ~ '^[0-9a-f]{64}$'::TEXT),
    CONSTRAINT project_renders_path_year CHECK (split_part(base_path, '/'::TEXT, 2) = (EXTRACT(YEAR FROM publish_date))::TEXT),
    CONSTRAINT project_renders_path_slug CHECK (split_part(trim(trailing '/'::TEXT FROM base_path), '/'::TEXT, array_length(string_to_array(trim(trailing '/'::TEXT FROM base_path), '/'::TEXT), 1)) = slug)
);
```

## Changes Needed to Databse

The new editor will need some additional information to properly facilitate it's functions, and the table itself needs updating to better accomodate all creation types.

### Changes

- publish_date
    - Change: Made non-nullable
    - Reason: A Null value will show that the render is not published yet, and as such will not be displayed to end users on the website.
- base_path
    - Change: Made nullable; it stays empty until the render is published and its files move from R2 staging to `/<year>/renders/<slug>/`
    - Reason: An unpublished render's files live in staging under its `id`, so it has no CDN folder yet. The year format and `project_renders_path_year` constraint are kept, and pass while either value is empty.
    - Change: No longer the primary key; kept unique instead
    - Reason: A primary key cannot be empty, and `base_path` is empty until the render is published; `id` identifies the render from upload onwards.
- project_renders_path_slug
    - Change: Simplified to check that `base_path` ends with `/<slug>/`
    - Reason: The format constraints already guarantee a slash-free slug and a trailing slash, so the segment-splitting expression is unnecessary.
- project_renders_base_path_format
    - Change: Uses the stricter `/<year>/renders/<slug>/` pattern from `021_catalog_admin.sql`
    - Reason: Every render folder follows that layout.
- original_image
    - Change: Limited to `.avif`, `.png`, `.jpg`, `.jpeg` and `.webp` files
    - Reason: The previous format check accepted any extension.
- tags
    - Change: Changed from `JSONB` to `TEXT[]`, defaulting to an empty list; tags must be lowercase and cannot be null
    - Reason: A plain text list is simpler to filter and check than JSON, and nothing downstream lowercases tags, so `Blender` and `blender` would otherwise be separate tags.
- project_renders_published_path
    - Change: Added; a render with a publish date must have a base path
    - Reason: A published render must point at its CDN folder.
- project_renders_publish_order_idx
    - Change: Restored, limited to published renders that are not hidden
    - Reason: The website only lists public renders, ordered by publish date.

### Column Removals

- content_hash
    - Reason: A render folder holds several files, and renders are not runnable software, so a single integrity hash adds data without a use.
    - Note: Slug collisions within a year were resolved with a hash prefix; append a short prefix of the render's `id` instead.
    - Follow-up: Remove `contentHash` from the `/v1` renders API (the `render_catalog` view below already drops it).

### Column Additions

- hidden
    - Type: Boolean
    - Reason: Hide renders from the public
- mature
    - Type: Boolean
    - Reason: Blur and obscure the image unless deliberately clicked
- id
    - Type: UUID
    - Reason: A stable primary key for each render, usable as the unique project identifier while the render is in R2 staging
- image_width, image_height
    - Type: Integer
    - Reason: Let the gallery and image modal reserve the image's space before it loads, so the layout does not shift
- image_alt
    - Type: Text, nullable
    - Reason: Describe the image for screen readers; the display name is a title, not a description. Existing renders have none, so the view falls back to the display name.
- updated_at
    - Type: Timestamp with time zone
    - Reason: Show when a render was last edited, and serve as the row version for the admin panel's optimistic locking. Already added by `021_catalog_admin.sql` and kept current by its `set_updated_at()` trigger.

### Public Catalog View

- render_catalog
    - Change: Only lists renders whose publish date has arrived and that are not hidden, and returns the new columns
    - Reason: A future publish date schedules a render, so "has a publish date" is not enough to show it. The partial index cannot use `CURRENT_DATE`, so the view filters on it.

### New Schema

```pgsql
CREATE TABLE project_renders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug TEXT NOT NULL,
    display_name TEXT NOT NULL,
    publish_date DATE,
    base_path TEXT UNIQUE,
    original_image TEXT NOT NULL,
    description TEXT NOT NULL,
    image_width INTEGER NOT NULL,
    image_height INTEGER NOT NULL,
    image_alt TEXT,
    tags TEXT[] NOT NULL DEFAULT '{}',
    upload_timestamp TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    hidden BOOLEAN NOT NULL DEFAULT FALSE,
    mature BOOLEAN NOT NULL DEFAULT FALSE,
    CONSTRAINT project_renders_slug_format CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    CONSTRAINT project_renders_base_path_format CHECK (base_path ~ '^/[0-9]{4}/renders/[a-z0-9]+(-[a-z0-9]+)*/$'),
    CONSTRAINT project_renders_original_image_format CHECK (original_image ~ '^[a-z0-9]+(-[a-z0-9]+)*\.(avif|png|jpe?g|webp)$'),
    CONSTRAINT project_renders_image_size CHECK (image_width > 0 AND image_height > 0),
    CONSTRAINT project_renders_tags_format CHECK (array_position(tags, NULL) IS NULL AND tags::TEXT = lower(tags::TEXT)),
    CONSTRAINT project_renders_path_year CHECK (split_part(base_path, '/', 2) = EXTRACT(YEAR FROM publish_date)::TEXT),
    CONSTRAINT project_renders_path_slug CHECK (base_path LIKE '%/' || slug || '/'),
    CONSTRAINT project_renders_published_path CHECK (publish_date IS NULL OR base_path IS NOT NULL)
);

CREATE INDEX project_renders_publish_order_idx
    ON project_renders (publish_date DESC, slug)
    WHERE publish_date IS NOT NULL AND NOT hidden;

CREATE TRIGGER project_renders_updated_at BEFORE UPDATE ON project_renders
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE OR REPLACE VIEW render_catalog AS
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
FROM project_renders r
WHERE r.publish_date <= CURRENT_DATE AND NOT r.hidden;
```

## Migration Plan

The new schema is created as a separate table beside `project_renders`, used only by the `/v2` API. The legacy table, the `render_catalog` view and `/v1/creations/renders` stay untouched, so systems still on `/v1` keep working until the migration is complete.

### 1. New table and migration

- Rename everything in the New Schema to avoid clashing with the legacy objects: the table (working name `creation_renders`), its constraints, index and trigger, and the view (working name `creation_render_catalog`).
- Add it as the next numbered migration in `database/` (currently `022_...`). It only creates the schema; rows are not migrations.
- Extend the catalog checks in `database/migrations.mjs` to cover the new table and view.

### 2. Seed script

A short Python script reads the current render catalog and writes a SQL seed file for the new table. I apply the seed file myself with my own database tool.

- Input: the current catalog from `/v1/creations/renders`, so the script needs no database credentials.
- For each render:
    - Copy `slug`, `display_name`, `publish_date`, `base_path`, `original_image`, `description` and `upload_timestamp` unchanged.
    - Generate an explicit `id` (UUID v4), so the seed file is reproducible and can be re-run with `ON CONFLICT (id) DO NOTHING`.
    - Convert `tags` from a JSON array to a lowercase `TEXT[]`, and report any render whose tags changed.
    - Read `image_width` and `image_height` from the original image on the CDN (Pillow, which reads AVIF, PNG, JPEG and WebP).
    - Set `hidden` and `mature` to `FALSE` and leave `image_alt` empty, to be filled in later through the editor.
    - Drop `content_hash`.
- Check each row against the new constraints (slug, path and filename formats, path year and slug) and list any failures instead of writing rows that the database would reject.
- Output: one SQL file with every `INSERT` in a single transaction.

### 3. `/v2` API

- Public: `GET /v2/creations/renders` reads the new view (published, not hidden, publish date reached).
- Admin: create, edit and delete routes for the render editor under `/v2/admin`, reading the table directly so unpublished and hidden renders are included.

### 4. Cutover

- Until cutover, new renders must be added to both tables, or adding to the legacy table stops once the seed is applied.
- Move the business site from `/v1` to `/v2/creations/renders` (adding `mature`, image size and alt text support).
- Once nothing uses `/v1/creations/renders`, retire it along with `render_catalog`, `project_renders` and the stale `database/render-catalog.md`.

## Changes to R2

A new R2 location will be added called "Staging", where a unique project identifier is made until a render title and slug is decided on and made. this will be the staging area where workers can process and output files before the files are moved to the
