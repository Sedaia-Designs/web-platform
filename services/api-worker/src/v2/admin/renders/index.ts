import type {
    ErrorResponse,
    RenderFile,
    RenderFilesResponse,
    RenderResponse,
} from '@sedaia/types/api/v2/responses';
import { z } from 'zod';
import type { Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { Client } from 'pg';
import type { AppEnv } from '~/env.ts';
import { CATALOG_RENDERS_TAG, purgeCache } from '~/lib/cache-purge.ts';
import { errorHandler } from '~/lib/error-handler.ts';
import { ApiException } from '~/lib/errors.ts';
import { createRouter } from '~/lib/router.ts';
import {
    CREATIONS_PREFIX,
    RENDER_DELETE_GRACE,
    RENDER_ID_METADATA,
    RENDER_IMAGE_HEADER_MAX_BYTES,
    RENDER_IMAGE_MAX_BYTES,
    RENDER_IMAGE_TYPES,
    RENDER_VARIANT_BOXES,
    RENDER_VARIANT_MAX_BYTES,
    RENDER_VARIANTS,
} from '~/v2/admin/constants.ts';
import {
    Audit,
    requestMeta,
    sessionPublicId,
    requireDangerConfirmed,
    requireRole,
    requireSession,
    useAdminDatabase,
} from '~/v2/admin/lib';
import {
    basePathTaken,
    createRender,
    currentDate,
    deleteRender,
    getRender,
    inSavepoint,
    inTransaction,
    listRenders,
    listRenderTags,
    lockBasePath,
    lockRender,
    markVariantsUpdated,
    publishRender,
    purgeRender,
    replaceRenderImage,
    reschedulePublish,
    restoreRender,
    updateRender,
} from './sql';
import { deleteFolder, removeRenderFiles } from './cleanup';
import { hasSize, readImageHeader, type HeaderResult } from './image-header';
import { renderFolder, stagingFolder, stagingKey } from './paths';
import { fitWithin } from './variants';

/**
 * The render catalog (`creation_renders`), under `/v2/admin/renders`.
 *
 * - `GET /`: every render, as {@link RenderResponse}s, unpublished first and then newest first
 * - `POST /`: adds an unpublished render from the editor's fields and its image's type and size
 *   (see {@link renderCreate}), and answers 201 with the new {@link RenderResponse}. Its slug
 *   and image name come from the display name. Audited as `render.create`.
 * - `GET /tags`: every tag any render uses, once each and sorted, as a `string[]`
 * - `GET /{id}`: one render, as {@link RenderResponse}. An id that isn't a UUID can't
 *   name a render, so it answers 404 like an unknown one.
 * - `PATCH /{id}`: saves the editor's fields (see {@link renderEdit}) and answers the saved
 *   {@link RenderResponse}. 409 when the render changed since the `updatedAt` sent, so a save
 *   can't overwrite someone else's. Audited as `render.update`.
 * - `DELETE /{id}`: schedules the render for deletion and answers the scheduled
 *   {@link RenderResponse}, whose `deleteAfter` says when the cron trigger removes its files and
 *   row (see `RENDER_DELETE_GRACE`). Needs a password confirmation (see
 *   `requireDangerConfirmed`), and the render's slug in the body (see {@link renderDelete}) as a
 *   second check that the right render is going. 400 when the slug doesn't match. Deleting a
 *   render that's already scheduled removes its files and row at once and answers 204 (502 when
 *   R2 fails; the cron trigger then finishes it, and it can't be restored). Audited as
 *   `render.delete`, with `immediate` for the second.
 * - `POST /{id}/restore`: cancels a scheduled deletion and answers the {@link RenderResponse}.
 *   409 when it isn't scheduled, or its time has passed. Audited as `render.restore`.
 * - A render scheduled for deletion can't be edited, uploaded to or published (409) until it's
 *   restored.
 * - `PUT /{id}/image`: streams the request body into R2 staging as an unpublished render's one
 *   image, replacing any earlier upload, and answers 204. Its `Content-Type`, and the format its
 *   bytes start with, must be the type its `originalImage` was named for (415), and its size the
 *   `imageWidth` × `imageHeight` it was created with (422). 409 once the render is published.
 *   502 when R2 fails. Audited as `render.image`.
 * - `PUT /{id}/image/{variant}`: the same for the render's `preview` or `thumbnail`, which the
 *   editor makes in the browser and stores beside the image as `<variant>.webp`. Every render
 *   needs both, so unlike the image they can be replaced after publishing: a published render's
 *   go straight into its CDN folder. Its `Content-Type` and bytes must be WebP (415), and its
 *   size the render's image fit within the variant's box (see `RENDER_VARIANT_BOXES`; 422).
 *   Audited as `render.image`, with the variant, and `published` for a CDN folder.
 * - `PATCH /{id}/image`: changes the image an unpublished render takes (see
 *   {@link renderImageChange}): its name, for the new type, and its size. Everything in its
 *   staging folder is deleted first, since the image, preview and thumbnail made from the old
 *   image no longer match, so it can't be published until the new ones are uploaded. Answers the
 *   saved {@link RenderResponse}. 409 once it's published, or when it changed since the
 *   `updatedAt` sent; 502 when R2 fails. Audited as `render.image`, with `replaced`.
 * - `POST /{id}/publish`: publishes an unpublished render (see {@link renderPublish}) on the
 *   date sent, or today without one, and answers the published {@link RenderResponse}. Its
 *   staged files move to `/<year>/renders/<slug>/` on the CDN; when another render's row has
 *   that folder, or R2 holds files there stamped with another render's id or with none, the
 *   slug gets a short prefix of the id. A future date schedules it: its files are
 *   on the CDN, but the public catalog lists it from that date. 400 for a date before today,
 *   409 when it changed or was published since the `updatedAt` sent, or before its image,
 *   preview and thumbnail were uploaded. 502 when copying to the CDN fails, after removing
 *   the copies already made, and 500 when saving the row fails, after removing all of them.
 *   Once the row is saved the publish stands, even if the staged files can't be removed
 *   (audited with `stagingLeft`). Saving never publishes; only this route does. Audited as
 *   `render.publish`.
 * - `PATCH /{id}/publish`: moves a scheduled render (published for a later date) to the date
 *   sent, or today without one, with the same body as publishing, and answers the
 *   {@link RenderResponse}. Within the same year only the date changes; in another, its files
 *   move to that year's folder, chosen as publishing does. 409 once its date has come, since it's
 *   public and its path can't change, or when it changed since the `updatedAt` sent; 400 for a
 *   date before today; 502 when R2 fails and 500 when saving the row fails, leaving its files
 *   where they were. Audited as `render.reschedule`, with `filesLeft` when the old folder
 *   couldn't be cleared.
 * - `DELETE /{id}/publish`: unschedules a scheduled render, sent with its `updatedAt` (see
 *   {@link renderUnschedule}): its files move back to staging and it's unpublished again, so it
 *   can be edited and published later. Answers the {@link RenderResponse}, with the same 409s,
 *   502 and 500 as rescheduling. Audited as `render.unschedule`.
 * - `GET /{id}/image`: an unpublished render's staged image. 404 once it is published (its
 *   image is then on the CDN) or before one was uploaded.
 * - `GET /{id}/image/{variant}`: the same for its staged `preview` or `thumbnail`.
 * - `GET /{id}/files`: what R2 holds of the render's image, preview and thumbnail, in staging or
 *   its CDN folder (see {@link RenderFilesResponse}), so the editor can show a missing one.
 *
 * Publishing, rescheduling and unscheduling each run in a transaction holding a lock keyed on the
 * render's id, so a second one for the same render meanwhile answers 409 (audited as `busy`)
 * instead of copying into the same folder and removing the first one's files. The folder each
 * chooses is checked again under a lock of its own, so two renders can't claim it at once. Every
 * file stored or copied carries its render's id in R2 (`RENDER_ID_METADATA`).
 *
 * Once a change to a published or scheduled render succeeds, the public catalog's cache tag is
 * purged, and so is each CDN URL it removed or replaced (see {@link purgeAfter}).
 *
 * Every route needs a session. Reading (`GET`) is open to any role; every other method needs a
 * sudoer or root, and answers 403 `Forbidden` to a `user` before anything is read or audited.
 *
 * Any other throw in a route that set up its audit is audited as `internal`, with the message,
 * before the usual 500.
 */
export const renders = createRouter();

renders.use('*', requireSession());

/** Changes to the catalog are for sudoers and root; a `user` can only look. */
const requireRenderEditor = requireRole('sudoer');
renders.use('*', (c, next) =>
    c.req.method === 'GET' || c.req.method === 'HEAD'
        ? next()
        : requireRenderEditor(c, next),
);

/** Each request's render audit, so {@link renders}' error handler can record a throw. */
const requestAudits = new WeakMap<Context<AppEnv>, Audit>();

renders.onError(async (error, c) => {
    const audit = requestAudits.get(c);
    if (
        audit &&
        !(error instanceof HTTPException) &&
        !(error instanceof ApiException)
    ) {
        try {
            await audit.record('failure', {
                reason: 'internal',
                id: c.req.param('id'),
                message: error instanceof Error ? error.message : String(error),
            });
        } catch (auditError) {
            console.error('Could not audit a render route failure', auditError);
        }
    }
    return errorHandler(error, c);
});

const renderId = z.uuid();

/**
 * The body of `PATCH /{id}`: the row version the editor loaded, and every field it edits.
 * Publishing and the image aren't edited here, so their fields are ignored.
 */
const renderEdit = z.object({
    updatedAt: z.iso.datetime({ offset: true }),
    displayName: z.string().trim().min(1).max(200),
    description: z.string().trim().min(1).max(10_000),
    // Empty falls back to the display name
    imageAlt: z
        .string()
        .trim()
        .max(1000)
        .nullable()
        .transform((alt) => alt || null),
    tags: z
        .array(z.string().trim().toLowerCase().min(1).max(64))
        .max(100)
        .transform((tags) => [...new Set(tags)]),
    hidden: z.boolean(),
    mature: z.boolean(),
});

/**
 * The body of `POST /`: the editor's fields, and the type and size of the image that will be
 * uploaded to the new render. Publishing happens later, once the render has a staged image.
 */
const renderCreate = renderEdit.omit({ updatedAt: true }).extend({
    image: z.object({
        contentType: z.enum(
            Object.keys(RENDER_IMAGE_TYPES) as [
                keyof typeof RENDER_IMAGE_TYPES,
            ],
        ),
        width: z.int().positive(),
        height: z.int().positive(),
    }),
});

/**
 * The body of `POST /{id}/publish`: the row version the editor loaded, and the scheduled date,
 * or `null` to publish today.
 */
const renderPublish = z.object({
    updatedAt: z.iso.datetime({ offset: true }),
    publishDate: z.iso.date().nullable(),
});

/** The body of `DELETE /{id}/publish`: the row version the editor loaded. */
const renderUnschedule = renderPublish.pick({ updatedAt: true });

/**
 * The body of `PATCH /{id}/image`: the row version the editor loaded, and the type and size of
 * the image that will replace the render's.
 */
const renderImageChange = z.object({
    updatedAt: z.iso.datetime({ offset: true }),
    image: renderCreate.shape.image,
});

/** The body of `DELETE /{id}`: the slug of the render being deleted, as the user typed it. */
const renderDelete = z.object({
    slug: z.string().trim().min(1),
});

/** Sets up a render audit, such as `render.update`, under the signed-in session's user. */
async function renderAudit(
    c: Context<AppEnv>,
    action:
        | 'render.create'
        | 'render.update'
        | 'render.delete'
        | 'render.image'
        | 'render.publish'
        | 'render.reschedule'
        | 'render.restore'
        | 'render.unschedule'
        | 'catalog.cache.purge',
): Promise<Audit> {
    const { session, hash } = c.get('adminSession')!;
    const audit = new Audit({
        db: await useAdminDatabase(c),
        userId: session.user_id,
        username: session.username,
        action,
        ...requestMeta(c),
        sessionId: await sessionPublicId(hash),
    });
    requestAudits.set(c, audit);
    return audit;
}

/**
 * Purges Cloudflare's cache after a render changed: the public catalog's tag when `catalog` is
 * set, and the CDN URL of each of `keys` (staging keys are skipped, since the CDN doesn't serve
 * them). A failed purge doesn't undo the change; it's audited as `catalog.cache.purge`, and the
 * catalog's own expiry catches up.
 */
async function purgeAfter(
    c: Context<AppEnv>,
    id: string,
    { catalog = false, keys = [] }: { catalog?: boolean; keys?: string[] },
): Promise<void> {
    const tags = catalog ? [CATALOG_RENDERS_TAG] : [];
    const cdnKeys = keys.filter((key) =>
        key.startsWith(`${CREATIONS_PREFIX}/`),
    );
    const result = await purgeCache(c.env, { tags, keys: cdnKeys });
    if (result.status !== 'failed') return;
    const audit = await renderAudit(c, 'catalog.cache.purge');
    await audit.record('failure', {
        id,
        tags,
        keys: cdnKeys,
        message: result.message,
    });
}

renders.get('/', async (c) => {
    const db = await useAdminDatabase(c);
    return c.json<RenderResponse[]>(await listRenders(db));
});

renders.post('/', async (c) => {
    const audit = await renderAudit(c, 'render.create');
    const body = renderCreate.safeParse(await c.req.json().catch(() => null));
    if (!body.success) {
        const message = issueMessage(body.error);
        await audit.record('failure', { reason: 'invalid_request', message });
        return c.json<ErrorResponse>({ error: message }, 400);
    }

    const { image, ...fields } = body.data;
    const slug = slugify(fields.displayName);
    const db = await useAdminDatabase(c);
    const render = await createRender(db, {
        ...fields,
        slug,
        originalImage: imageName(slug, RENDER_IMAGE_TYPES[image.contentType]),
        imageWidth: image.width,
        imageHeight: image.height,
    });

    await audit.record('success', { id: render.id, slug });
    return c.json<RenderResponse>(render, 201);
});

// Registered before `/:id`, which would otherwise answer 404 for "tags"
renders.get('/tags', async (c) => {
    const db = await useAdminDatabase(c);
    return c.json<string[]>(await listRenderTags(db));
});

renders.get('/:id', async (c) => {
    const id = renderId.safeParse(c.req.param('id'));
    if (!id.success) return c.json<ErrorResponse>({ error: 'Not found' }, 404);

    const db = await useAdminDatabase(c);
    const render = await getRender(db, id.data);
    if (!render) return c.json<ErrorResponse>({ error: 'Not found' }, 404);

    return c.json<RenderResponse>(render);
});

renders.patch('/:id', async (c) => {
    const id = renderId.safeParse(c.req.param('id'));
    if (!id.success) return c.json<ErrorResponse>({ error: 'Not found' }, 404);

    const audit = await renderAudit(c, 'render.update');
    const body = renderEdit.safeParse(await c.req.json().catch(() => null));
    if (!body.success) {
        const message = issueMessage(body.error);
        await audit.record('failure', {
            reason: 'invalid_request',
            id: id.data,
            message,
        });
        return c.json<ErrorResponse>({ error: message }, 400);
    }

    const { updatedAt, ...edit } = body.data;
    const db = await useAdminDatabase(c);
    const result = await updateRender(db, id.data, updatedAt, edit);

    if (result.status === 'missing') {
        return c.json<ErrorResponse>({ error: 'Not found' }, 404);
    }
    if (result.status === 'deleted') {
        await audit.record('failure', { reason: 'deleted', id: id.data });
        return deletedConflict(c);
    }
    if (result.status === 'conflict') {
        await audit.record('failure', { reason: 'conflict', id: id.data });
        return c.json<ErrorResponse>(
            {
                error: 'This render was changed since you opened it. Reload it to see the changes, then edit again.',
            },
            409,
        );
    }

    await audit.record('success', { id: id.data });
    if (result.render.basePath !== null) {
        await purgeAfter(c, id.data, { catalog: true });
    }
    return c.json<RenderResponse>(result.render);
});

// The confirmation is consumed before the route runs, so a refused delete needs a new one
renders.delete('/:id', requireDangerConfirmed(), async (c) => {
    const id = renderId.safeParse(c.req.param('id'));
    if (!id.success) return c.json<ErrorResponse>({ error: 'Not found' }, 404);

    const audit = await renderAudit(c, 'render.delete');
    const body = renderDelete.safeParse(await c.req.json().catch(() => null));
    if (!body.success) {
        await audit.record('failure', {
            reason: 'invalid_request',
            id: id.data,
        });
        return c.json<ErrorResponse>(
            { error: "Type the render's slug to delete it." },
            400,
        );
    }

    const db = await useAdminDatabase(c);
    const result = await deleteRender(
        db,
        id.data,
        body.data.slug,
        RENDER_DELETE_GRACE,
    );

    if (result.status === 'missing') {
        return c.json<ErrorResponse>({ error: 'Not found' }, 404);
    }
    if (result.status === 'mismatch') {
        await audit.record('failure', { reason: 'slug_mismatch', id: id.data });
        return c.json<ErrorResponse>(
            { error: "That slug doesn't match this render." },
            400,
        );
    }
    if (result.status === 'due') {
        return deleteNow(c, audit, db, result.render);
    }

    await audit.record('success', {
        id: id.data,
        slug: body.data.slug,
        deleteAfter: result.render.deleteAfter,
    });
    if (result.render.basePath !== null) {
        await purgeAfter(c, id.data, { catalog: true });
    }
    return c.json<RenderResponse>(result.render);
});

/**
 * Removes a render that a second delete made due: its files, then its row, answering 204. When R2
 * fails, the row stays due for the cron trigger to finish, and this answers 502. Either way, the
 * CDN URLs of the files already removed are purged.
 */
async function deleteNow(
    c: Context<AppEnv>,
    audit: Audit,
    db: Client,
    render: RenderResponse,
) {
    const { id, slug, basePath } = render;
    const removed: string[] = [];
    let response: Response;
    try {
        const objects = await removeRenderFiles(
            c.env.ASSETS_BUCKET,
            render,
            removed,
        );
        const purged = await purgeRender(db, id);
        await audit.record('success', {
            id,
            slug,
            basePath,
            immediate: true,
            objects,
            purged,
        });
        response = c.body(null, 204);
    } catch (error) {
        console.error(`Could not remove render ${id}`, error);
        await audit.record('failure', {
            reason: 'r2_error',
            id,
            immediate: true,
            message: error instanceof Error ? error.message : String(error),
        });
        response = c.json<ErrorResponse>(
            {
                error: "This render can't be restored any more, but its files couldn't all be removed. The hourly cleanup will finish deleting it.",
            },
            502,
        );
    }
    await purgeAfter(c, id, { catalog: basePath !== null, keys: removed });
    return response;
}

renders.post('/:id/restore', async (c) => {
    const id = renderId.safeParse(c.req.param('id'));
    if (!id.success) return c.json<ErrorResponse>({ error: 'Not found' }, 404);

    const audit = await renderAudit(c, 'render.restore');
    const db = await useAdminDatabase(c);
    const result = await restoreRender(db, id.data);

    if (result.status === 'missing') {
        return c.json<ErrorResponse>({ error: 'Not found' }, 404);
    }
    if (result.status === 'not_deleted') {
        await audit.record('failure', { reason: 'not_deleted', id: id.data });
        return c.json<ErrorResponse>(
            { error: "This render isn't scheduled for deletion." },
            409,
        );
    }
    if (result.status === 'expired') {
        await audit.record('failure', { reason: 'expired', id: id.data });
        return c.json<ErrorResponse>(
            {
                error: "This render's files are being removed; it can't be restored.",
            },
            409,
        );
    }

    await audit.record('success', { id: id.data });
    if (result.render.basePath !== null) {
        await purgeAfter(c, id.data, { catalog: true });
    }
    return c.json<RenderResponse>(result.render);
});

/** The 409 for a change to a render scheduled for deletion. */
function deletedConflict(c: Context<AppEnv>) {
    return c.json<ErrorResponse>(
        {
            error: 'This render is scheduled for deletion. Restore it before changing it.',
        },
        409,
    );
}

renders.put('/:id/image', async (c) => {
    const id = renderId.safeParse(c.req.param('id'));
    if (!id.success) return c.json<ErrorResponse>({ error: 'Not found' }, 404);

    const audit = await renderAudit(c, 'render.image');
    const db = await useAdminDatabase(c);
    const render = await getRender(db, id.data);
    if (!render) return c.json<ErrorResponse>({ error: 'Not found' }, 404);

    return storeUpload(c, audit, render, {
        key: stagingKey(render),
        contentType: imageType(render.originalImage),
        maxBytes: RENDER_IMAGE_MAX_BYTES,
        size: { width: render.imageWidth, height: render.imageHeight },
    });
});

renders.put('/:id/image/:variant', async (c) => {
    const id = renderId.safeParse(c.req.param('id'));
    const variant = z.enum(RENDER_VARIANTS).safeParse(c.req.param('variant'));
    if (!id.success || !variant.success) {
        return c.json<ErrorResponse>({ error: 'Not found' }, 404);
    }

    const audit = await renderAudit(c, 'render.image');
    const db = await useAdminDatabase(c);
    const render = await getRender(db, id.data);
    if (!render) return c.json<ErrorResponse>({ error: 'Not found' }, 404);

    return storeUpload(c, audit, render, {
        key: renderFolder(render) + variantName(variant.data),
        contentType: 'image/webp',
        maxBytes: RENDER_VARIANT_MAX_BYTES,
        size: fitWithin(
            { width: render.imageWidth, height: render.imageHeight },
            RENDER_VARIANT_BOXES[variant.data],
        ),
        variant: variant.data,
        stored: () => markVariantsUpdated(db, render.id),
    });
});

renders.patch('/:id/image', async (c) => {
    const id = renderId.safeParse(c.req.param('id'));
    if (!id.success) return c.json<ErrorResponse>({ error: 'Not found' }, 404);

    const audit = await renderAudit(c, 'render.image');
    const body = renderImageChange.safeParse(
        await c.req.json().catch(() => null),
    );
    if (!body.success) {
        const message = issueMessage(body.error);
        await audit.record('failure', {
            reason: 'invalid_request',
            id: id.data,
            replaced: true,
            message,
        });
        return c.json<ErrorResponse>({ error: message }, 400);
    }

    const db = await useAdminDatabase(c);
    const render = await getRender(db, id.data);
    if (!render) return c.json<ErrorResponse>({ error: 'Not found' }, 404);
    if (render.deleteAfter !== null) {
        await audit.record('failure', {
            reason: 'deleted',
            id: id.data,
            replaced: true,
        });
        return deletedConflict(c);
    }
    if (render.basePath !== null) {
        await audit.record('failure', {
            reason: 'published',
            id: id.data,
            replaced: true,
        });
        return c.json<ErrorResponse>(
            { error: "A published render's images can't be replaced." },
            409,
        );
    }
    // Checked before anything is deleted, so a stale editor can't empty the staging folder
    if (render.updatedAt !== body.data.updatedAt) {
        await audit.record('failure', {
            reason: 'conflict',
            id: id.data,
            replaced: true,
        });
        return imageConflict(c);
    }

    // The image, preview and thumbnail all came from the old image, so none of them stay
    let removed: number;
    try {
        removed = await deleteFolder(
            c.env.ASSETS_BUCKET,
            stagingFolder(render),
        );
    } catch (error) {
        console.error(`Could not clear render ${id.data}'s staging`, error);
        await audit.record('failure', {
            reason: 'r2_error',
            id: id.data,
            replaced: true,
            message: error instanceof Error ? error.message : String(error),
        });
        return c.json<ErrorResponse>(
            {
                error: "The render's old images couldn't be removed. Try again.",
            },
            502,
        );
    }

    const { image } = body.data;
    const originalImage = imageName(
        render.slug,
        RENDER_IMAGE_TYPES[image.contentType],
    );
    const result = await replaceRenderImage(db, id.data, body.data.updatedAt, {
        originalImage,
        imageWidth: image.width,
        imageHeight: image.height,
    });
    if (result.status === 'conflict') {
        await audit.record('failure', {
            reason: 'conflict',
            id: id.data,
            replaced: true,
            removed,
        });
        return imageConflict(c);
    }

    await audit.record('success', {
        id: id.data,
        replaced: true,
        originalImage,
        width: image.width,
        height: image.height,
        removed,
    });
    return c.json<RenderResponse>(result.render);
});

/** The 409 for an image change to a render that changed since the editor loaded it. */
function imageConflict(c: Context<AppEnv>) {
    return c.json<ErrorResponse>(
        {
            error: 'This render was changed since you opened it. Reload it, then choose the image again.',
        },
        409,
    );
}

/**
 * Streams a request body into R2 for a render, replacing any earlier upload at `key`, and
 * answers 204: 409 for the image once the render is published (a variant may still be
 * replaced, in its CDN folder), 415 for a
 * `Content-Type` or file format other than `contentType`, 411 without a length, 413 past
 * `maxBytes`, and 422 when the file's pixel size isn't `size`. The format and size come from the
 * file's own header, read before anything is stored. 502 when R2 fails, and 500 when `stored`
 * throws once the file is in R2. When the render was published, moved or removed while the body
 * streamed, the file is deleted from the folder it left and the answer is 409.
 */
async function storeUpload(
    c: Context<AppEnv>,
    audit: Audit,
    render: RenderResponse,
    upload: {
        key: string;
        contentType: string | undefined;
        maxBytes: number;
        size: { width: number; height: number };
        variant?: (typeof RENDER_VARIANTS)[number];
        /** Run once the file is in R2. */
        stored?: () => Promise<void>;
    },
) {
    const { id } = render;
    const variant = upload.variant;

    if (render.deleteAfter !== null) {
        await audit.record('failure', { reason: 'deleted', id, variant });
        return deletedConflict(c);
    }

    // A published render's image is fixed on the CDN; its variants can be made again
    const published = render.basePath !== null;
    if (published && variant === undefined) {
        await audit.record('failure', { reason: 'published', id, variant });
        return c.json<ErrorResponse>(
            { error: "A published render's images can't be replaced." },
            409,
        );
    }

    const contentType = c.req.header('Content-Type')?.split(';')[0]?.trim();
    if (contentType !== upload.contentType) {
        await audit.record('failure', {
            reason: 'wrong_type',
            id,
            variant,
            contentType,
        });
        return c.json<ErrorResponse>(
            {
                error: `This render's ${variant ?? 'image'} must be ${upload.contentType ?? 'an image'}.`,
            },
            415,
        );
    }

    // R2 needs the length up front to take a stream, and it caps what passes through
    const size = Number(c.req.header('Content-Length'));
    const body = c.req.raw.body;
    if (!Number.isSafeInteger(size) || size <= 0 || body === null) {
        await audit.record('failure', { reason: 'no_length', id, variant });
        return c.json<ErrorResponse>(
            { error: 'Choose an image to upload.' },
            411,
        );
    }
    if (size > upload.maxBytes) {
        await audit.record('failure', {
            reason: 'too_large',
            id,
            variant,
            size,
        });
        return c.json<ErrorResponse>(
            {
                error: `The ${variant ?? 'image'} is too large; the limit is ${upload.maxBytes / 1024 / 1024} MB.`,
            },
            413,
        );
    }

    const what = variant ?? 'image';
    const { result, stream } = await readHeader(body);
    if (result.status !== 'found') {
        await stream.cancel();
        await audit.record('failure', {
            reason: result.status === 'unknown' ? 'wrong_format' : 'no_header',
            id,
            variant,
        });
        return c.json<ErrorResponse>(
            {
                error:
                    result.status === 'unknown'
                        ? `This ${what} isn't a readable ${formatName(contentType)} file.`
                        : `This ${what}'s size couldn't be read from the file.`,
            },
            result.status === 'unknown' ? 415 : 422,
        );
    }
    const { header } = result;
    if (header.contentType !== contentType) {
        await stream.cancel();
        await audit.record('failure', {
            reason: 'wrong_format',
            id,
            variant,
            contentType,
            format: header.contentType,
        });
        return c.json<ErrorResponse>(
            {
                error: `This ${what} was sent as ${formatName(contentType)}, but the file is ${formatName(header.contentType)}.`,
            },
            415,
        );
    }
    // Variants are made upright from the upright image, so only the image may be turned
    const expected = upload.size;
    const sizeMatches = variant
        ? header.width === expected.width && header.height === expected.height
        : hasSize(header, expected.width, expected.height);
    if (!sizeMatches) {
        await stream.cancel();
        await audit.record('failure', {
            reason: 'wrong_size',
            id,
            variant,
            width: header.width,
            height: header.height,
            expected,
        });
        return c.json<ErrorResponse>(
            {
                error: variant
                    ? `This ${variant} is ${header.width} × ${header.height}, but this render's must be ${expected.width} × ${expected.height}. Choose the image again to remake it.`
                    : `This image is ${header.width} × ${header.height}, but the render was saved for ${expected.width} × ${expected.height}. Choose the image again.`,
            },
            422,
        );
    }

    let first: boolean;
    try {
        first = (await c.env.ASSETS_BUCKET.head(upload.key)) === null;
        // The header was read off the body, so R2 gets the rest at the length the request gave
        await c.env.ASSETS_BUCKET.put(
            upload.key,
            stream.pipeThrough(new FixedLengthStream(size)),
            {
                httpMetadata: { contentType },
                customMetadata: { [RENDER_ID_METADATA]: id },
            },
        );
    } catch (error) {
        console.error(`Could not store ${upload.key}`, error);
        await audit.record('failure', {
            reason: 'r2_error',
            id,
            variant,
            key: upload.key,
            message: error instanceof Error ? error.message : String(error),
        });
        return c.json<ErrorResponse>(
            { error: `The ${what} couldn't be stored. Try again.` },
            502,
        );
    }

    // A publish or schedule move may have run while the body streamed, leaving this file in a
    // folder the render no longer uses
    const current = await getRender(await useAdminDatabase(c), id);
    if (current === null || renderFolder(current) !== renderFolder(render)) {
        const strayLeft = !(await removeStray(c, id, upload.key));
        await audit.record('failure', {
            reason: 'moved',
            id,
            variant,
            key: upload.key,
            ...(strayLeft && { strayLeft }),
        });
        return c.json<ErrorResponse>(
            {
                error: `This render was published or moved while the ${what} uploaded. Reload it, then try again.`,
            },
            409,
        );
    }

    try {
        await upload.stored?.();
    } catch (error) {
        console.error(`Could not save the upload of ${upload.key}`, error);
        await audit.record('failure', {
            reason: 'db_error',
            id,
            variant,
            key: upload.key,
            message: error instanceof Error ? error.message : String(error),
        });
        // The file was still replaced, so a published render's cached copy has to go
        if (published) await purgeAfter(c, id, { keys: [upload.key] });
        return c.json<ErrorResponse>(
            {
                error: `The ${what} was stored, but the render couldn't be updated. Try again.`,
            },
            500,
        );
    }

    await audit.record('success', {
        id,
        variant,
        key: upload.key,
        size,
        first,
        ...(published && { published }),
    });
    // A replaced variant keeps its CDN URL, so the cached copy has to go
    if (published) await purgeAfter(c, id, { keys: [upload.key] });
    return c.body(null, 204);
}

/**
 * Deletes an upload stored in a folder its render left, and purges its CDN URL when it was in
 * the render's old CDN folder. A failure is only logged.
 *
 * @return Whether the file is gone.
 */
async function removeStray(
    c: Context<AppEnv>,
    id: string,
    key: string,
): Promise<boolean> {
    try {
        await c.env.ASSETS_BUCKET.delete(key);
    } catch (error) {
        console.error(`Could not remove the stray upload ${key}`, error);
        return false;
    }
    await purgeAfter(c, id, { keys: [key] });
    return true;
}

/**
 * Reads the start of an upload until its header says its format and size, up to
 * `RENDER_IMAGE_HEADER_MAX_BYTES`. Answers what was found, and a stream of the whole body, the
 * bytes already read included, to store or cancel.
 */
async function readHeader(body: ReadableStream<Uint8Array>): Promise<{
    result: HeaderResult;
    stream: ReadableStream<Uint8Array>;
}> {
    const reader = body.getReader();
    let buffer = new Uint8Array(64 * 1024);
    let length = 0;
    let result: HeaderResult = { status: 'incomplete' };

    while (length < RENDER_IMAGE_HEADER_MAX_BYTES) {
        const { done, value } = await reader.read();
        if (done) break;
        if (length + value.byteLength > buffer.byteLength) {
            const grown = new Uint8Array(
                Math.max(buffer.byteLength * 2, length + value.byteLength),
            );
            grown.set(buffer.subarray(0, length));
            buffer = grown;
        }
        buffer.set(value, length);
        length += value.byteLength;
        result = readImageHeader(buffer.subarray(0, length));
        if (result.status !== 'incomplete') break;
    }

    const head = buffer.subarray(0, length);
    const stream = new ReadableStream<Uint8Array>({
        start(controller) {
            if (head.byteLength > 0) controller.enqueue(head);
        },
        async pull(controller) {
            const { done, value } = await reader.read();
            if (done) controller.close();
            else controller.enqueue(value);
        },
        cancel(reason) {
            return reader.cancel(reason);
        },
    });
    return { result, stream };
}

/** A content type's format name for messages, such as `PNG`. */
function formatName(contentType: string | undefined): string {
    return contentType?.replace(/^image\//, '').toUpperCase() ?? 'image';
}

renders.get('/:id/image', async (c) => {
    const id = renderId.safeParse(c.req.param('id'));
    if (!id.success) return c.json<ErrorResponse>({ error: 'Not found' }, 404);
    return serveStaged(c, id.data, (render) => stagingKey(render));
});

renders.get('/:id/image/:variant', async (c) => {
    const id = renderId.safeParse(c.req.param('id'));
    const variant = z.enum(RENDER_VARIANTS).safeParse(c.req.param('variant'));
    if (!id.success || !variant.success) {
        return c.json<ErrorResponse>({ error: 'Not found' }, 404);
    }
    return serveStaged(
        c,
        id.data,
        (render) => stagingFolder(render) + variantName(variant.data),
    );
});

/**
 * Answers one of an unpublished render's staged files, at the key `keyOf` gives. 404 once it is
 * published (its files are then on the CDN) or before that file was uploaded.
 */
async function serveStaged(
    c: Context<AppEnv>,
    id: string,
    keyOf: (render: RenderResponse) => string,
) {
    const db = await useAdminDatabase(c);
    const render = await getRender(db, id);
    if (!render || render.basePath !== null) {
        return c.json<ErrorResponse>({ error: 'Not found' }, 404);
    }

    const object = await c.env.ASSETS_BUCKET.get(keyOf(render), {
        onlyIf: c.req.raw.headers,
    });
    if (!object) return c.json<ErrorResponse>({ error: 'Not found' }, 404);

    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set('ETag', object.httpEtag);
    // Replaced by a new upload, so revalidated on every use
    headers.set('Cache-Control', 'private, no-cache');
    // Without a body the ETag still matched, so the browser's copy is current
    if (!('body' in object))
        return new Response(null, { status: 304, headers });
    return new Response(object.body, { headers });
}

renders.get('/:id/files', async (c) => {
    const id = renderId.safeParse(c.req.param('id'));
    if (!id.success) return c.json<ErrorResponse>({ error: 'Not found' }, 404);

    const db = await useAdminDatabase(c);
    const render = await getRender(db, id.data);
    if (!render) return c.json<ErrorResponse>({ error: 'Not found' }, 404);

    const bucket = c.env.ASSETS_BUCKET;
    const folder = renderFolder(render);
    const [image, preview, thumbnail] = await Promise.all([
        describeFile(bucket, folder + render.originalImage),
        ...RENDER_VARIANTS.map((variant) =>
            describeFile(bucket, folder + variantName(variant)),
        ),
    ]);
    return c.json<RenderFilesResponse>({
        location: render.basePath === null ? 'staging' : 'cdn',
        image: image!,
        preview: preview!,
        thumbnail: thumbnail!,
    });
});

/** Most bytes of a stored file read for its pixel size, which every format puts near its start. */
const FILE_HEADER_BYTES = 64 * 1024;

/** What R2 holds at `key`: its size, type and time, and the pixel size its header gives. */
async function describeFile(
    bucket: R2Bucket,
    key: string,
): Promise<RenderFile> {
    const object = await bucket.head(key);
    if (object === null) return { key, stored: null };

    let width: number | null = null;
    let height: number | null = null;
    if (object.size > 0) {
        const start = await bucket.get(key, {
            range: {
                offset: 0,
                length: Math.min(object.size, FILE_HEADER_BYTES),
            },
        });
        if (start !== null) {
            const header = readImageHeader(
                new Uint8Array(await start.arrayBuffer()),
            );
            if (header.status === 'found') {
                ({ width, height } = header.header);
            }
        }
    }

    return {
        key,
        stored: {
            bytes: object.size,
            contentType: object.httpMetadata?.contentType ?? null,
            uploaded: object.uploaded.toISOString(),
            width,
            height,
        },
    };
}

renders.post('/:id/publish', async (c) => {
    const id = renderId.safeParse(c.req.param('id'));
    if (!id.success) return c.json<ErrorResponse>({ error: 'Not found' }, 404);

    const audit = await renderAudit(c, 'render.publish');
    const body = renderPublish.safeParse(await c.req.json().catch(() => null));
    if (!body.success) {
        const message = issueMessage(body.error);
        await audit.record('failure', {
            reason: 'invalid_request',
            id: id.data,
            message,
        });
        return c.json<ErrorResponse>({ error: message }, 400);
    }

    const db = await useAdminDatabase(c);
    const bucket = c.env.ASSETS_BUCKET;
    const copies: string[] = [];
    let outcome: Response | Published;
    try {
        outcome = await inTransaction(db, () =>
            publishLocked(c, audit, db, id.data, body.data, copies),
        );
    } catch (error) {
        // Nothing was saved, so the copies made before the throw have nothing pointing at them
        await removeCopies(bucket, id.data, copies);
        throw error;
    }
    if (outcome instanceof Response) return outcome;

    // The render is published now; staged files left behind go when it's deleted
    const { render, keys, basePath, publishDate, today } = outcome;
    let stagingLeft = false;
    try {
        await bucket.delete(keys);
    } catch (error) {
        console.error(`Could not clear render ${id.data}'s staging`, error);
        stagingLeft = true;
    }

    await audit.record('success', {
        id: id.data,
        basePath,
        publishDate,
        scheduled: publishDate > today,
        ...(stagingLeft && { stagingLeft }),
    });
    await purgeAfter(c, id.data, { catalog: true });
    return c.json<RenderResponse>(render);
});

/** A publish saved under its locks, with the staged keys to delete once it's committed. */
interface Published {
    render: RenderResponse;
    keys: string[];
    basePath: string;
    publishDate: string;
    today: string;
}

/**
 * The part of a publish that runs in its transaction: it takes the render's lock, reads the render
 * again under it, checks it, chooses its folder under that folder's lock, copies the staged files
 * there and saves the row. A second publish of the same render meanwhile is refused at the lock,
 * rather than copying into the same folder and removing what this one copied.
 *
 * @param copies Collects each CDN key copied to, so the caller can remove them when the
 *     transaction throws.
 * @return The refusal to answer with, or what the caller finishes once it's committed.
 */
async function publishLocked(
    c: Context<AppEnv>,
    audit: Audit,
    db: Client,
    id: string,
    body: z.infer<typeof renderPublish>,
    copies: string[],
): Promise<Response | Published> {
    if (!(await lockRender(db, id))) {
        await audit.record('failure', { reason: 'busy', id });
        return busyConflict(c);
    }
    const render = await getRender(db, id);
    if (!render) return c.json<ErrorResponse>({ error: 'Not found' }, 404);
    if (render.deleteAfter !== null) {
        await audit.record('failure', { reason: 'deleted', id });
        return deletedConflict(c);
    }
    if (render.basePath !== null || render.updatedAt !== body.updatedAt) {
        await audit.record('failure', { reason: 'conflict', id });
        return publishConflict(c);
    }

    // The public catalog compares with the database's date, so this does too
    const today = await currentDate(db);
    const publishDate = body.publishDate ?? today;
    if (publishDate < today) {
        await audit.record('failure', { reason: 'past_date', id, publishDate });
        return c.json<ErrorResponse>(
            { error: `Choose a publish date on or after ${today}.` },
            400,
        );
    }

    const bucket = c.env.ASSETS_BUCKET;
    const staging = stagingFolder(render);
    const staged = await bucket.list({ prefix: staging });
    const keys = staged.objects.map((object) => object.key);
    if (!keys.includes(stagingKey(render))) {
        await audit.record('failure', { reason: 'no_image', id });
        return c.json<ErrorResponse>(
            { error: "Upload the render's image before publishing it." },
            409,
        );
    }
    // The site shows these, so a render isn't published without them
    const missing = RENDER_VARIANTS.filter(
        (variant) => !keys.includes(staging + variantName(variant)),
    );
    if (missing.length > 0) {
        await audit.record('failure', { reason: 'no_variants', id, missing });
        return c.json<ErrorResponse>(
            {
                error: `This render has no ${missing.join(' or ')} yet. Regenerate them, then publish.`,
            },
            409,
        );
    }

    const free = await freeBasePath(db, bucket, render, publishDate);
    if (free.status === 'taken') {
        await audit.record('failure', {
            reason: 'path_taken',
            id,
            basePath: free.basePath,
        });
        return pathTaken(c, free.basePath);
    }
    const { slug, basePath } = free;

    // Copied before the row changes, so a published row always has its files. R2 can't move
    // objects, so the staged copies are deleted once the row is committed.
    const folder = `${CREATIONS_PREFIX}${basePath}`;
    try {
        await copyKeys(bucket, id, keys, staging, folder, copies);
    } catch (error) {
        console.error(`Could not copy render ${id} to ${folder}`, error);
        await removeCopies(bucket, id, copies.splice(0));
        await audit.record('failure', {
            reason: 'r2_error',
            id,
            basePath,
            message: error instanceof Error ? error.message : String(error),
        });
        return c.json<ErrorResponse>(
            { error: "The render's files couldn't be published. Try again." },
            502,
        );
    }

    let result: Awaited<ReturnType<typeof publishRender>>;
    try {
        result = await inSavepoint(db, () =>
            publishRender(db, id, body.updatedAt, {
                slug,
                basePath,
                publishDate,
            }),
        );
    } catch (error) {
        console.error(`Could not save render ${id}'s publish`, error);
        await removeCopies(bucket, id, copies.splice(0));
        await audit.record('failure', {
            reason: 'db_error',
            id,
            basePath,
            message: error instanceof Error ? error.message : String(error),
        });
        return c.json<ErrorResponse>(
            { error: "The render couldn't be published. Try again." },
            500,
        );
    }
    if (result.status === 'conflict') {
        await removeCopies(bucket, id, copies.splice(0));
        await audit.record('failure', { reason: 'conflict', id });
        return publishConflict(c);
    }

    return { render: result.render, keys, basePath, publishDate, today };
}

/**
 * Removes the CDN copies of a publish that didn't go through. A failure here is only logged,
 * so the caller can still answer with the publish's own error.
 */
async function removeCopies(
    bucket: R2Bucket,
    id: string,
    copies: string[],
): Promise<void> {
    if (copies.length === 0) return;
    try {
        await bucket.delete(copies);
    } catch (error) {
        console.error(`Could not remove render ${id}'s partial copies`, error);
    }
}

/** The 409 for a publish of a render that changed or was published since the editor loaded it. */
function publishConflict(c: Context<AppEnv>) {
    return c.json<ErrorResponse>(
        {
            error: 'This render was changed or published since you opened it. Reload it, then try again.',
        },
        409,
    );
}

/** The 409 for a publishing change while another request is changing the same render's. */
function busyConflict(c: Context<AppEnv>) {
    return c.json<ErrorResponse>(
        {
            error: 'This render is being published or moved by another request. Reload it in a moment, then try again.',
        },
        409,
    );
}

renders.patch('/:id/publish', async (c) => {
    const id = renderId.safeParse(c.req.param('id'));
    if (!id.success) return c.json<ErrorResponse>({ error: 'Not found' }, 404);

    const audit = await renderAudit(c, 'render.reschedule');
    const body = renderPublish.safeParse(await c.req.json().catch(() => null));
    if (!body.success) {
        const message = issueMessage(body.error);
        await audit.record('failure', {
            reason: 'invalid_request',
            id: id.data,
            message,
        });
        return c.json<ErrorResponse>({ error: message }, 400);
    }

    const db = await useAdminDatabase(c);
    return changeSchedule(c, audit, db, id.data, async (render, copies) => {
        // The public catalog compares with the database's date, so this does too
        const today = await currentDate(db);
        const refused = await refuseUnlessScheduled(
            c,
            audit,
            render,
            body.data.updatedAt,
            today,
        );
        if (refused) return refused;

        const publishDate = body.data.publishDate ?? today;
        if (publishDate < today) {
            await audit.record('failure', {
                reason: 'past_date',
                id: render.id,
                publishDate,
            });
            return c.json<ErrorResponse>(
                { error: `Choose a publish date on or after ${today}.` },
                400,
            );
        }

        const details = {
            from: render.publishDate,
            publishDate,
            scheduled: publishDate > today,
        };

        // Within the same year its folder stays where it is, so only the date changes
        if (publishDate.slice(0, 4) === render.publishDate!.slice(0, 4)) {
            const result = await reschedulePublish(
                db,
                render.id,
                body.data.updatedAt,
                { slug: render.slug, basePath: render.basePath, publishDate },
            );
            if (result.status === 'conflict') {
                await audit.record('failure', {
                    reason: 'conflict',
                    id: render.id,
                });
                return scheduleConflict(c);
            }
            return {
                render: result.render,
                keys: [],
                details: { basePath: render.basePath, ...details },
            };
        }

        const free = await freeBasePath(
            db,
            c.env.ASSETS_BUCKET,
            render,
            publishDate,
        );
        if (free.status === 'taken') {
            await audit.record('failure', {
                reason: 'path_taken',
                id: render.id,
                basePath: free.basePath,
            });
            return pathTaken(c, free.basePath);
        }
        const { slug, basePath } = free;
        return moveScheduledFiles(
            c,
            audit,
            db,
            render,
            `${CREATIONS_PREFIX}${basePath}`,
            () =>
                reschedulePublish(db, render.id, body.data.updatedAt, {
                    slug,
                    basePath,
                    publishDate,
                }),
            { basePath, ...details },
            copies,
        );
    });
});

renders.delete('/:id/publish', async (c) => {
    const id = renderId.safeParse(c.req.param('id'));
    if (!id.success) return c.json<ErrorResponse>({ error: 'Not found' }, 404);

    const audit = await renderAudit(c, 'render.unschedule');
    const body = renderUnschedule.safeParse(
        await c.req.json().catch(() => null),
    );
    if (!body.success) {
        const message = issueMessage(body.error);
        await audit.record('failure', {
            reason: 'invalid_request',
            id: id.data,
            message,
        });
        return c.json<ErrorResponse>({ error: message }, 400);
    }

    const db = await useAdminDatabase(c);
    return changeSchedule(c, audit, db, id.data, async (render, copies) => {
        const today = await currentDate(db);
        const refused = await refuseUnlessScheduled(
            c,
            audit,
            render,
            body.data.updatedAt,
            today,
        );
        if (refused) return refused;

        // Unpublished, it has no folder to need a longer slug for
        const slug = baseSlug(render);
        return moveScheduledFiles(
            c,
            audit,
            db,
            render,
            stagingFolder(render),
            () =>
                reschedulePublish(db, render.id, body.data.updatedAt, {
                    slug,
                    basePath: null,
                    publishDate: null,
                }),
            { from: render.publishDate, basePath: render.basePath },
            copies,
        );
    });
});

/** A schedule change saved under its lock, with the old keys to delete once it's committed. */
interface Moved {
    render: RenderResponse;
    /** The files in the folder it left; none when it kept its folder. */
    keys: string[];
    /** What the audit records beside the render's id. */
    details: Record<string, unknown>;
}

/**
 * Runs a reschedule or unschedule: `change`, in a transaction holding the render's lock, with the
 * render read again under it, then once that's committed, deletes the files in the folder it left,
 * audits the change and purges the cache. A second change to the same render meanwhile is
 * refused at the lock, rather than removing the files this one copied.
 *
 * @param change Checks the render and saves its new schedule. It answers the refusal to send, or
 *     what was saved; each CDN or staging key it copies to goes into `copies`, so they can be
 *     removed when the transaction throws.
 */
async function changeSchedule(
    c: Context<AppEnv>,
    audit: Audit,
    db: Client,
    id: string,
    change: (
        render: RenderResponse,
        copies: string[],
    ) => Promise<Response | Moved>,
): Promise<Response> {
    const bucket = c.env.ASSETS_BUCKET;
    const copies: string[] = [];
    let outcome: Response | Moved;
    try {
        outcome = await inTransaction(db, async () => {
            if (!(await lockRender(db, id))) {
                await audit.record('failure', { reason: 'busy', id });
                return busyConflict(c);
            }
            const render = await getRender(db, id);
            if (!render) {
                return c.json<ErrorResponse>({ error: 'Not found' }, 404);
            }
            return change(render, copies);
        });
    } catch (error) {
        // Nothing was saved, so the copies made before the throw have nothing pointing at them
        await removeCopies(bucket, id, copies);
        throw error;
    }
    if (outcome instanceof Response) return outcome;

    // The row points at the new folder now. A file left in the old one keeps its render's id, so
    // no other render takes that folder over it (see folderHeldElsewhere)
    const { render, keys, details } = outcome;
    let filesLeft = false;
    try {
        if (keys.length > 0) await bucket.delete(keys);
    } catch (error) {
        console.error(`Could not clear render ${id}'s old folder`, error);
        filesLeft = true;
    }

    await audit.record('success', {
        id,
        ...details,
        ...(filesLeft && { filesLeft }),
    });
    await purgeAfter(c, id, { catalog: true, keys });
    return c.json<RenderResponse>(render);
}

/**
 * Refuses to change a render's publishing unless it's scheduled: published for a date after
 * `today`, not scheduled for deletion, and still the version the editor loaded (`updatedAt`).
 * Once its date arrives it's public, and its path can't change.
 *
 * @return The refusal to answer with, or `undefined` when it can change.
 */
async function refuseUnlessScheduled(
    c: Context<AppEnv>,
    audit: Audit,
    render: RenderResponse,
    updatedAt: string,
    today: string,
): Promise<Response | undefined> {
    if (render.deleteAfter !== null) {
        await audit.record('failure', { reason: 'deleted', id: render.id });
        return deletedConflict(c);
    }
    if (render.publishDate === null) {
        await audit.record('failure', { reason: 'unpublished', id: render.id });
        return c.json<ErrorResponse>(
            { error: "This render isn't scheduled. Publish it instead." },
            409,
        );
    }
    if (render.publishDate <= today) {
        await audit.record('failure', { reason: 'public', id: render.id });
        return c.json<ErrorResponse>(
            {
                error: "This render is already public, so its date can't change.",
            },
            409,
        );
    }
    if (render.updatedAt !== updatedAt) {
        await audit.record('failure', { reason: 'conflict', id: render.id });
        return scheduleConflict(c);
    }
    return undefined;
}

/**
 * Copies a scheduled render's files from its CDN folder to `to`, then runs `save`, which saves its
 * row, in a savepoint. They're copied first, so the row never points at a folder without them;
 * {@link changeSchedule} deletes the old ones once it's committed. When a copy fails, or `save`
 * finds the row changed, the copies already made are removed and the files stay where they were.
 * The same happens when `save` throws, which is audited as `db_error` and answers 500.
 *
 * @param details What the audit records beside the render's id.
 * @param copies Collects each key copied to.
 */
async function moveScheduledFiles(
    c: Context<AppEnv>,
    audit: Audit,
    db: Client,
    render: RenderResponse,
    to: string,
    save: () => Promise<
        | { status: 'rescheduled'; render: RenderResponse }
        | { status: 'conflict' }
    >,
    details: Record<string, unknown>,
    copies: string[],
): Promise<Response | Moved> {
    const bucket = c.env.ASSETS_BUCKET;
    const from = renderFolder(render);
    let keys: string[];
    try {
        const listed = await bucket.list({ prefix: from });
        keys = listed.objects.map((object) => object.key);
        await copyKeys(bucket, render.id, keys, from, to, copies);
    } catch (error) {
        console.error(`Could not copy render ${render.id} to ${to}`, error);
        await removeCopies(bucket, render.id, copies.splice(0));
        await audit.record('failure', {
            reason: 'r2_error',
            id: render.id,
            ...details,
            message: error instanceof Error ? error.message : String(error),
        });
        return c.json<ErrorResponse>(
            { error: "The render's files couldn't be moved. Try again." },
            502,
        );
    }

    let result: Awaited<ReturnType<typeof save>>;
    try {
        result = await inSavepoint(db, save);
    } catch (error) {
        console.error(`Could not save render ${render.id}'s move`, error);
        await removeCopies(bucket, render.id, copies.splice(0));
        await audit.record('failure', {
            reason: 'db_error',
            id: render.id,
            ...details,
            message: error instanceof Error ? error.message : String(error),
        });
        return c.json<ErrorResponse>(
            { error: "The render's schedule couldn't be saved. Try again." },
            500,
        );
    }
    if (result.status === 'conflict') {
        await removeCopies(bucket, render.id, copies.splice(0));
        await audit.record('failure', { reason: 'conflict', id: render.id });
        return scheduleConflict(c);
    }

    return { render: result.render, keys, details };
}

/** The 409 for a schedule change to a render that changed or went public since the editor loaded it. */
function scheduleConflict(c: Context<AppEnv>) {
    return c.json<ErrorResponse>(
        {
            error: 'This render was changed or went public since you opened it. Reload it, then try again.',
        },
        409,
    );
}

/**
 * The folder a render takes when it's published on `publishDate`: `/<year>/renders/<slug>/`, or,
 * since two renders in one year can share a name, its slug with a prefix of its id when that one
 * is taken. `taken` when both are.
 *
 * A folder is taken when another render's row has it, or when R2 holds files there that aren't
 * this render's (see {@link folderHeldElsewhere}). Each folder is checked under its lock, held
 * until the caller's transaction ends, so a render publishing into it meanwhile has either saved
 * its row by then or waits until this one has.
 */
async function freeBasePath(
    db: Client,
    bucket: R2Bucket,
    render: RenderResponse,
    publishDate: string,
): Promise<
    | { status: 'free'; slug: string; basePath: string }
    | { status: 'taken'; basePath: string }
> {
    const year = publishDate.slice(0, 4);
    const plain = baseSlug(render);
    const prefixed = `${plain}-${render.id.slice(0, 8)}`;
    for (const slug of [plain, prefixed]) {
        const basePath = `/${year}/renders/${slug}/`;
        await lockBasePath(db, basePath);
        if (await basePathTaken(db, basePath)) continue;
        const folder = `${CREATIONS_PREFIX}${basePath}`;
        if (await folderHeldElsewhere(bucket, folder, render.id)) continue;
        return { status: 'free', slug, basePath };
    }
    return { status: 'taken', basePath: `/${year}/renders/${prefixed}/` };
}

/**
 * Whether R2 holds a file under `folder` that isn't render `id`'s: one stamped with another
 * render's id, such as a leftover from a move whose old folder couldn't be cleared, or one with no
 * id, such as a render published before the panel. Its own files, from an attempt that couldn't
 * remove its copies, don't count.
 */
async function folderHeldElsewhere(
    bucket: R2Bucket,
    folder: string,
    id: string,
): Promise<boolean> {
    let cursor: string | undefined;
    do {
        const page = await bucket.list({
            prefix: folder,
            cursor,
            include: ['customMetadata'],
        });
        if (
            page.objects.some(
                (object) => object.customMetadata?.[RENDER_ID_METADATA] !== id,
            )
        ) {
            return true;
        }
        cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    return false;
}

/** A render's slug without the prefix of its id that a taken folder gave it (see {@link freeBasePath}). */
function baseSlug(render: Pick<RenderResponse, 'id' | 'slug'>): string {
    const prefix = `-${render.id.slice(0, 8)}`;
    return render.slug.endsWith(prefix)
        ? render.slug.slice(0, -prefix.length)
        : render.slug;
}

/** The 409 for a folder that another render already has. */
function pathTaken(c: Context<AppEnv>, basePath: string) {
    return c.json<ErrorResponse>(
        { error: `Another render already uses ${basePath}.` },
        409,
    );
}

/**
 * Copies each of render `id`'s `keys` from the `from` folder to the same name under `to`. Each
 * target goes into `copies` before its put, so one that fails partway can be removed with the rest.
 */
async function copyKeys(
    bucket: R2Bucket,
    id: string,
    keys: string[],
    from: string,
    to: string,
    copies: string[],
): Promise<void> {
    for (const key of keys) {
        const target = to + key.slice(from.length);
        copies.push(target);
        await copyObject(bucket, id, key, target);
    }
}

/**
 * Copies one of render `id`'s R2 objects, streaming it, and stamps the copy with the id. R2 only
 * takes a stream of a known length, so the body goes through a `FixedLengthStream` of the
 * object's size.
 */
async function copyObject(
    bucket: R2Bucket,
    id: string,
    from: string,
    to: string,
): Promise<void> {
    const object = await bucket.get(from);
    if (!object)
        throw new Error(`R2 object ${from} vanished while being copied`);
    await bucket.put(
        to,
        object.body.pipeThrough(new FixedLengthStream(object.size)),
        {
            httpMetadata: object.httpMetadata,
            customMetadata: {
                ...object.customMetadata,
                [RENDER_ID_METADATA]: id,
            },
        },
    );
}

/** A refused body's first issue as a message, with the field it is about. */
function issueMessage(error: z.ZodError): string {
    const issue = error.issues[0];
    const where = issue?.path.length ? `${issue.path.join('.')}: ` : '';
    return `${where}${issue?.message ?? 'Invalid request'}`;
}

/**
 * A display name as a slug: lowercase ASCII words joined by hyphens, accents dropped. A name
 * with no such letters, such as one in another script, becomes `render`.
 */
export function slugify(name: string): string {
    const slug = name
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .slice(0, 80)
        .replace(/^-+|-+$/g, '');
    return slug || 'render';
}

/**
 * A render's image name for its slug and extension. A name a variant uses, such as
 * `preview.webp`, would be overwritten by it, so that slug takes a `-render` suffix.
 */
function imageName(slug: string, extension: string): string {
    const name = `${slug}.${extension}`;
    return RENDER_VARIANTS.some((variant) => variantName(variant) === name)
        ? `${slug}-render.${extension}`
        : name;
}

/** A variant's file name beside the image, such as `preview.webp`. */
function variantName(variant: (typeof RENDER_VARIANTS)[number]): string {
    return `${variant}.webp`;
}

/** The content type a render's image name was given for, or `undefined` for another name. */
function imageType(originalImage: string): string | undefined {
    const extension = originalImage.slice(originalImage.lastIndexOf('.') + 1);
    if (extension === 'jpeg') return 'image/jpeg';
    return Object.entries(RENDER_IMAGE_TYPES).find(
        ([, saved]) => saved === extension,
    )?.[0];
}
