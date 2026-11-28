import type { Client } from 'pg';
import type { RenderResponse } from '@sedaia/types/api/v2/responses';

/**
 * Loads one render by id, hidden and unpublished ones included. The row is built as JSON in
 * Postgres, so dates arrive as strings rather than `Date`s shifted into the Worker's zone.
 * `null` when no render has that id.
 */
export async function getRender(
    db: Client,
    id: string,
): Promise<RenderResponse | null> {
    const { rows } = await db.query<{ render: RenderResponse }>({
        text: `SELECT jsonb_build_object(
                          'id', id,
                          'slug', slug,
                          'displayName', display_name,
                          'publishDate', publish_date,
                          'basePath', base_path,
                          'originalImage', original_image,
                          'description', description,
                          'imageWidth', image_width,
                          'imageHeight', image_height,
                          'imageAlt', image_alt,
                          'tags', tags,
                          'uploadTimestamp', upload_timestamp,
                          'updatedAt', updated_at,
                          'hidden', hidden,
                          'mature', mature
                      ) AS render
               FROM creation_renders
               WHERE id = $1`,
        values: [id],
    });
    return rows[0]?.render ?? null;
}
