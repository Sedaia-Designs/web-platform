import type { Client } from 'pg';
import type { RenderResponse } from '@sedaia/types/api/v2/responses';

/**
 * One `creation_renders` row as a {@link RenderResponse}. Built as JSON in Postgres, so dates
 * arrive as strings rather than `Date`s shifted into the Worker's zone.
 */
const renderJson = `jsonb_build_object(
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
)`;

/**
 * Lists every render, hidden and unpublished ones included: unpublished first, then newest
 * publish date first.
 */
export async function listRenders(db: Client): Promise<RenderResponse[]> {
    const { rows } = await db.query<{ render: RenderResponse }>(
        `SELECT ${renderJson} AS render
         FROM creation_renders
         ORDER BY publish_date DESC NULLS FIRST, slug`,
    );
    return rows.map((row) => row.render);
}

/** Loads one render by id, hidden and unpublished ones included. `null` when no render has that id. */
export async function getRender(
    db: Client,
    id: string,
): Promise<RenderResponse | null> {
    const { rows } = await db.query<{ render: RenderResponse }>({
        text: `SELECT ${renderJson} AS render
               FROM creation_renders
               WHERE id = $1`,
        values: [id],
    });
    return rows[0]?.render ?? null;
}

/** Lists every tag used by any render, hidden and unpublished ones included, once each and sorted. */
export async function listRenderTags(db: Client): Promise<string[]> {
    const { rows } = await db.query<{ tag: string }>(
        `SELECT DISTINCT unnest(tags) AS tag
         FROM creation_renders
         ORDER BY tag`,
    );
    return rows.map((row) => row.tag);
}
