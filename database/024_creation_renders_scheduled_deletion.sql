-- Deleting a render in the admin panel schedules it instead of removing it at once, so a
-- mistake can be restored. delete_after is when the API Worker's cron trigger removes the
-- render's files from R2 and then its row: a day after an unpublished render is deleted, and
-- seven days after a published one. Clearing it restores the render. While it is set, the
-- public catalog leaves the render out.
ALTER TABLE creation_renders ADD COLUMN delete_after TIMESTAMPTZ;

CREATE INDEX creation_renders_delete_after_idx
    ON creation_renders (delete_after)
    WHERE delete_after IS NOT NULL;

CREATE OR REPLACE VIEW creation_render_catalog AS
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
WHERE r.publish_date <= CURRENT_DATE AND NOT r.hidden AND r.delete_after IS NULL;
