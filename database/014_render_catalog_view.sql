-- Public render catalog for API consumers. Keep the original metadata and
-- derive the image path from the stored directory and filename.
CREATE OR REPLACE VIEW render_catalog AS
SELECT COALESCE(
    jsonb_agg(
        jsonb_build_object(
            'slug', r.slug,
            'displayName', r.display_name,
            'publishDate', r.publish_date,
            'basePath', r.base_path,
            'originalImage', r.original_image,
            'imagePath', r.base_path || r.original_image,
            'description', r.description,
            'tags', r.tags,
            'uploadTimestamp', r.upload_timestamp,
            'contentHash', r.content_hash
        ) ORDER BY r.publish_date DESC, r.slug
    ),
    '[]'::jsonb
) AS data
FROM project_renders r;
