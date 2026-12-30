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
    'variantsUpdatedAt', variants_updated_at,
    'hidden', hidden,
    'mature', mature,
    'deleteAfter', delete_after
)`;

/**
 * Lists every render, hidden, unpublished and deleted ones included: unpublished first, then
 * newest publish date first.
 */
export async function listRenders(db: Client): Promise<RenderResponse[]> {
    const { rows } = await db.query<{ render: RenderResponse }>(
        `SELECT ${renderJson} AS render
         FROM creation_renders
         ORDER BY publish_date DESC NULLS FIRST, slug`,
    );
    return rows.map((row) => row.render);
}

/**
 * Records that one of a render's variants was just stored, so its URLs change. The row's
 * `updated_at` stays as it was, since this isn't an edit.
 */
export async function markVariantsUpdated(
    db: Client,
    id: string,
): Promise<void> {
    await db.query({
        text: `UPDATE creation_renders SET variants_updated_at = now() WHERE id = $1`,
        values: [id],
    });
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
 * editor loaded, so a save can't overwrite a change made since, and while it isn't deleted.
 *
 * @return `updated` with the saved render, `deleted` when it is scheduled for deletion,
 *     `conflict` when it changed since `updatedAt`, or `missing` when no render has that id.
 */
export async function updateRender(
    db: Client,
    id: string,
    updatedAt: string,
    edit: RenderEdit,
): Promise<
    | { status: 'updated'; render: RenderResponse }
    | { status: 'deleted' }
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
               WHERE id = $1 AND updated_at = $2::timestamptz AND delete_after IS NULL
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

    const { rows: found } = await db.query<{ deleted: boolean }>({
        text: `SELECT delete_after IS NOT NULL AS deleted FROM creation_renders WHERE id = $1`,
        values: [id],
    });
    if (!found[0]) return { status: 'missing' };
    return found[0].deleted ? { status: 'deleted' } : { status: 'conflict' };
}

/**
 * Schedules one render for deletion, but only when `slug` is its slug, so a stale or mistyped
 * confirmation can't delete another render. The cron trigger removes it once `delete_after`
 * passes: `unpublishedGrace` from now while it's unpublished, or `publishedGrace` once it's
 * published, both as Postgres intervals such as `1 day`. Until then {@link restoreRender} can
 * bring it back.
 *
 * Deleting a render that's already scheduled makes it due now, so it can no longer be restored
 * and the caller removes it at once (the cron trigger does, should that fail).
 *
 * @return `deleted` with the scheduled render, `due` with a render that was already scheduled
 *     and is now due, `mismatch` when its slug isn't `slug`, or `missing` when no render has
 *     that id.
 */
export async function deleteRender(
    db: Client,
    id: string,
    slug: string,
    grace: { unpublishedGrace: string; publishedGrace: string },
): Promise<
    | { status: 'deleted'; render: RenderResponse }
    | { status: 'due'; render: RenderResponse }
    | { status: 'mismatch' }
    | { status: 'missing' }
> {
    // now() is fixed for the statement, and both graces are positive, so `due` is only true for
    // a render that was already scheduled
    const { rows } = await db.query<{ render: RenderResponse; due: boolean }>({
        text: `UPDATE creation_renders
               SET delete_after = CASE
                   WHEN delete_after IS NOT NULL THEN LEAST(delete_after, now())
                   WHEN publish_date IS NULL THEN now() + $3::interval
                   ELSE now() + $4::interval
               END
               WHERE id = $1 AND slug = $2
               RETURNING ${renderJson} AS render, delete_after <= now() AS due`,
        values: [id, slug, grace.unpublishedGrace, grace.publishedGrace],
    });
    if (rows[0]) {
        const { render, due } = rows[0];
        return due ? { status: 'due', render } : { status: 'deleted', render };
    }

    const { rows: found } = await db.query({
        text: `SELECT 1 FROM creation_renders WHERE id = $1`,
        values: [id],
    });
    return found.length > 0 ? { status: 'mismatch' } : { status: 'missing' };
}

/**
 * Restores a render scheduled for deletion, while its `delete_after` hasn't passed: once it
 * has, the cron trigger may already be removing its files.
 *
 * @return `restored` with the render, `not_deleted` when it isn't scheduled for deletion,
 *     `expired` when its time has passed, or `missing` when no render has that id.
 */
export async function restoreRender(
    db: Client,
    id: string,
): Promise<
    | { status: 'restored'; render: RenderResponse }
    | { status: 'not_deleted' }
    | { status: 'expired' }
    | { status: 'missing' }
> {
    const { rows } = await db.query<{ render: RenderResponse }>({
        text: `UPDATE creation_renders
               SET delete_after = NULL
               WHERE id = $1 AND delete_after > now()
               RETURNING ${renderJson} AS render`,
        values: [id],
    });
    if (rows[0]) return { status: 'restored', render: rows[0].render };

    const { rows: found } = await db.query<{ deleted: boolean }>({
        text: `SELECT delete_after IS NOT NULL AS deleted FROM creation_renders WHERE id = $1`,
        values: [id],
    });
    if (!found[0]) return { status: 'missing' };
    return found[0].deleted ? { status: 'expired' } : { status: 'not_deleted' };
}

/** A render the cron trigger removes: where its files are in R2. */
export interface DueRender {
    id: string;
    slug: string;
    basePath: string | null;
}

/**
 * Lists the renders whose `delete_after` has passed, up to `limit`: those never failed first,
 * oldest first, then those that failed, the longest since their last failure first. A render
 * whose removal keeps failing moves behind the others, so it can't hold up the rest.
 */
export async function listDueRenders(
    db: Client,
    limit: number,
): Promise<DueRender[]> {
    const { rows } = await db.query<DueRender>({
        text: `SELECT id, slug, base_path AS "basePath"
               FROM creation_renders
               WHERE delete_after <= now()
               ORDER BY purge_failed_at NULLS FIRST, delete_after
               LIMIT $1`,
        values: [limit],
    });
    return rows;
}

/** Records that removing a due render failed, which moves it behind the others next run. */
export async function markPurgeFailed(db: Client, id: string): Promise<void> {
    await db.query({
        text: `UPDATE creation_renders SET purge_failed_at = now() WHERE id = $1`,
        values: [id],
    });
}

/**
 * Removes a render's row once its files are gone, but only while its `delete_after` has still
 * passed, so a render restored meanwhile stays.
 *
 * @return Whether the row was removed.
 */
export async function purgeRender(db: Client, id: string): Promise<boolean> {
    const { rowCount } = await db.query({
        text: `DELETE FROM creation_renders WHERE id = $1 AND delete_after <= now()`,
        values: [id],
    });
    return Boolean(rowCount);
}

/**
 * Lists unpublished renders that aren't scheduled for deletion and haven't changed for `age`
 * (a Postgres interval), as candidates for an abandoned create: one whose image never arrived.
 */
export async function listStaleUnpublished(
    db: Client,
    age: string,
): Promise<{ id: string; originalImage: string }[]> {
    const { rows } = await db.query<{ id: string; originalImage: string }>({
        text: `SELECT id, original_image AS "originalImage"
               FROM creation_renders
               WHERE publish_date IS NULL AND delete_after IS NULL
                 AND updated_at < now() - $1::interval`,
        values: [age],
    });
    return rows;
}

/**
 * Schedules an abandoned create for deletion `grace` from now, while it's still unpublished,
 * not scheduled, and unchanged since it was listed.
 *
 * @return Whether it was scheduled.
 */
export async function scheduleAbandoned(
    db: Client,
    id: string,
    age: string,
    grace: string,
): Promise<boolean> {
    const { rowCount } = await db.query({
        text: `UPDATE creation_renders
               SET delete_after = now() + $3::interval
               WHERE id = $1 AND publish_date IS NULL AND delete_after IS NULL
                 AND updated_at < now() - $2::interval`,
        values: [id, age, grace],
    });
    return Boolean(rowCount);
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

/**
 * Runs `work` in a transaction, committing once it returns and rolling back when it throws. The
 * locks below last until then. Hyperdrive keeps one connection for a transaction, so they hold
 * across its queries.
 */
export async function inTransaction<T>(
    db: Client,
    work: () => Promise<T>,
): Promise<T> {
    await db.query('BEGIN');
    // A folder's lock is waited for, but not forever
    await db.query(`SET LOCAL lock_timeout = '30s'`);
    let result: T;
    try {
        result = await work();
    } catch (error) {
        await db.query('ROLLBACK').catch((rollbackError: unknown) => {
            console.error('Could not roll back a render change', rollbackError);
        });
        throw error;
    }
    await db.query('COMMIT');
    return result;
}

/**
 * Runs `work` in a savepoint of the open transaction, so a throw from it undoes only its own
 * changes and the transaction can go on, to audit the failure for one.
 */
export async function inSavepoint<T>(
    db: Client,
    work: () => Promise<T>,
): Promise<T> {
    await db.query('SAVEPOINT render_change');
    try {
        const result = await work();
        await db.query('RELEASE SAVEPOINT render_change');
        return result;
    } catch (error) {
        await db.query('ROLLBACK TO SAVEPOINT render_change');
        throw error;
    }
}

/**
 * Takes the lock on one render's publishing, keyed on its id, until the transaction ends, so one
 * publish, reschedule or unschedule of it runs at a time.
 *
 * @return Whether it was taken; `false` while another request holds it.
 */
export async function lockRender(db: Client, id: string): Promise<boolean> {
    const { rows } = await db.query<{ locked: boolean }>({
        text: `SELECT pg_try_advisory_xact_lock(hashtextextended($1, 0)) AS locked`,
        values: [`creation_renders:id:${id}`],
    });
    return rows[0]?.locked ?? false;
}

/**
 * Takes the lock on one CDN folder until the transaction ends, waiting for a request that holds
 * it, so two renders can't both claim the folder before either row says so.
 */
export async function lockBasePath(
    db: Client,
    basePath: string,
): Promise<void> {
    await db.query({
        text: `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`,
        values: [`creation_renders:path:${basePath}`],
    });
}

/** Today in the catalog's fixed zone, which the public view compares publish dates with. */
export async function currentDate(db: Client): Promise<string> {
    const { rows } = await db.query<{ today: string }>(
        `SELECT catalog_today()::text AS today`,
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
                 AND publish_date IS NULL AND base_path IS NULL AND delete_after IS NULL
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

/**
 * Changes a scheduled render's publishing: a new `basePath` and `publishDate` reschedule it, and
 * `null` for both unschedules it back to unpublished. `slug` replaces its slug, since its folder
 * in the new year may need a longer one, or none once it's unscheduled. Only while its date is
 * still after the catalog's today, it isn't scheduled for deletion, and its `updated_at` still
 * matches the one the editor loaded.
 *
 * @return `rescheduled` with the saved render, or `conflict` when it changed, went public or was
 *     deleted since `updatedAt`.
 */
export async function reschedulePublish(
    db: Client,
    id: string,
    updatedAt: string,
    publish: {
        slug: string;
        basePath: string | null;
        publishDate: string | null;
    },
): Promise<
    { status: 'rescheduled'; render: RenderResponse } | { status: 'conflict' }
> {
    const { rows } = await db.query<{ render: RenderResponse }>({
        text: `UPDATE creation_renders
               SET slug = $3, base_path = $4, publish_date = $5::date
               WHERE id = $1 AND updated_at = $2::timestamptz
                 AND publish_date > catalog_today() AND delete_after IS NULL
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
        ? { status: 'rescheduled', render: rows[0].render }
        : { status: 'conflict' };
}

/**
 * Points an unpublished render at a new image: its name, for the new type, and its size. The
 * upload time becomes now. Only while it is still unpublished, not scheduled for deletion, and its
 * `updated_at` still matches the one the editor loaded.
 *
 * @return `replaced` with the saved render, or `conflict` when it changed, was published or was
 *     deleted since `updatedAt`.
 */
export async function replaceRenderImage(
    db: Client,
    id: string,
    updatedAt: string,
    image: { originalImage: string; imageWidth: number; imageHeight: number },
): Promise<
    { status: 'replaced'; render: RenderResponse } | { status: 'conflict' }
> {
    const { rows } = await db.query<{ render: RenderResponse }>({
        text: `UPDATE creation_renders
               SET original_image = $3, image_width = $4, image_height = $5,
                   upload_timestamp = now()
               WHERE id = $1 AND updated_at = $2::timestamptz
                 AND publish_date IS NULL AND base_path IS NULL AND delete_after IS NULL
               RETURNING ${renderJson} AS render`,
        values: [
            id,
            updatedAt,
            image.originalImage,
            image.imageWidth,
            image.imageHeight,
        ],
    });
    return rows[0]
        ? { status: 'replaced', render: rows[0].render }
        : { status: 'conflict' };
}
