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

/** The fields the render editor changes; publishing and the image are handled elsewhere. */
export interface RenderEdit {
    displayName: string;
    description: string;
    imageAlt: string | null;
    tags: string[];
    hidden: boolean;
    mature: boolean;
}

/**
 * Saves an edit to one render, but only while its `updated_at` still matches the one the
 * editor loaded, so a save can't overwrite a change made since.
 *
 * @return `updated` with the saved render, `conflict` when it changed since `updatedAt`, or
 *     `missing` when no render has that id.
 */
export async function updateRender(
    db: Client,
    id: string,
    updatedAt: string,
    edit: RenderEdit,
): Promise<
    | { status: 'updated'; render: RenderResponse }
    | { status: 'conflict' }
    | { status: 'missing' }
> {
    const { rows } = await db.query<{ render: RenderResponse }>({
        text: `UPDATE creation_renders
               SET display_name = $3,
                   description = $4,
                   image_alt = $5,
                   tags = $6::text[],
                   hidden = $7,
                   mature = $8
               WHERE id = $1 AND updated_at = $2::timestamptz
               RETURNING ${renderJson} AS render`,
        values: [
            id,
            updatedAt,
            edit.displayName,
            edit.description,
            edit.imageAlt,
            edit.tags,
            edit.hidden,
            edit.mature,
        ],
    });
    if (rows[0]) return { status: 'updated', render: rows[0].render };

    const { rowCount } = await db.query({
        text: `SELECT 1 FROM creation_renders WHERE id = $1`,
        values: [id],
    });
    return rowCount ? { status: 'conflict' } : { status: 'missing' };
}

/**
 * Deletes one render, but only when `slug` is its slug, so a stale or mistyped confirmation
 * can't delete another render.
 *
 * @return `deleted`, `mismatch` when the render's slug isn't `slug`, or `missing` when no render
 *     has that id.
 */
export async function deleteRender(
    db: Client,
    id: string,
    slug: string,
): Promise<{ status: 'deleted' | 'mismatch' | 'missing' }> {
    const { rowCount } = await db.query({
        text: `DELETE FROM creation_renders WHERE id = $1 AND slug = $2`,
        values: [id, slug],
    });
    if (rowCount) return { status: 'deleted' };

    const { rowCount: exists } = await db.query({
        text: `SELECT 1 FROM creation_renders WHERE id = $1`,
        values: [id],
    });
    return exists ? { status: 'mismatch' } : { status: 'missing' };
}

/** A new render's fields: the editor's, and the names and size of its one image. */
export interface RenderCreate extends RenderEdit {
    slug: string;
    originalImage: string;
    imageWidth: number;
    imageHeight: number;
}

/**
 * Adds an unpublished render. Its image is uploaded after, into staging under the new id, so it
 * has no base path or publish date yet.
 *
 * @return The new render.
 */
export async function createRender(
    db: Client,
    render: RenderCreate,
): Promise<RenderResponse> {
    const { rows } = await db.query<{ render: RenderResponse }>({
        text: `INSERT INTO creation_renders (
                   slug, display_name, original_image, description, image_width,
                   image_height, image_alt, tags, hidden, mature, upload_timestamp
               )
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8::text[], $9, $10, now())
               RETURNING ${renderJson} AS render`,
        values: [
            render.slug,
            render.displayName,
            render.originalImage,
            render.description,
            render.imageWidth,
            render.imageHeight,
            render.imageAlt,
            render.tags,
            render.hidden,
            render.mature,
        ],
    });
    return rows[0]!.render;
}

/** Postgres' current date, which the public view compares publish dates with. */
export async function currentDate(db: Client): Promise<string> {
    const { rows } = await db.query<{ today: string }>(
        `SELECT CURRENT_DATE::text AS today`,
    );
    return rows[0]!.today;
}

/** Whether another render already has `basePath`. */
export async function basePathTaken(
    db: Client,
    basePath: string,
): Promise<boolean> {
    const { rowCount } = await db.query({
        text: `SELECT 1 FROM creation_renders WHERE base_path = $1`,
        values: [basePath],
    });
    return Boolean(rowCount);
}

/**
 * Publishes one render under `basePath` on `publishDate`, but only while it is still unpublished
 * and its `updated_at` still matches the one the editor loaded. `slug` replaces its slug, since a
 * collision in that year can lengthen it.
 *
 * @return `published` with the saved render, or `conflict` when it changed or was published since
 *     `updatedAt`.
 */
export async function publishRender(
    db: Client,
    id: string,
    updatedAt: string,
    publish: { slug: string; basePath: string; publishDate: string },
): Promise<
    { status: 'published'; render: RenderResponse } | { status: 'conflict' }
> {
    const { rows } = await db.query<{ render: RenderResponse }>({
        text: `UPDATE creation_renders
               SET slug = $3, base_path = $4, publish_date = $5::date
               WHERE id = $1 AND updated_at = $2::timestamptz
                 AND publish_date IS NULL AND base_path IS NULL
               RETURNING ${renderJson} AS render`,
        values: [
            id,
            updatedAt,
            publish.slug,
            publish.basePath,
            publish.publishDate,
        ],
    });
    return rows[0]
        ? { status: 'published', render: rows[0].render }
        : { status: 'conflict' };
}
