import type {
    ErrorResponse,
    RenderResponse,
} from '@sedaia/types/api/v2/responses';
import { z } from 'zod';
import type { Context } from 'hono';
import type { AppEnv } from '~/env.ts';
import { createRouter } from '~/lib/router.ts';
import {
    RENDER_IMAGE_MAX_BYTES,
    RENDER_IMAGE_TYPES,
    RENDER_STAGING_PREFIX,
} from '~/v2/admin/constants.ts';
import {
    Audit,
    requestMeta,
    requireDangerConfirmed,
    requireSession,
    useAdminDatabase,
} from '~/v2/admin/lib';
import {
    createRender,
    deleteRender,
    getRender,
    listRenders,
    listRenderTags,
    updateRender,
} from './sql';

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
 * - `DELETE /{id}`: deletes the render's row and answers 204. Needs a password confirmation
 *   (see `requireDangerConfirmed`), and the render's slug in the body (see {@link renderDelete})
 *   as a second check that the right render is going. 400 when the slug doesn't match. Audited
 *   as `render.delete`. The render's files on the CDN are left in place.
 * - `PUT /{id}/image`: streams the request body into R2 staging as an unpublished render's one
 *   image, replacing any earlier upload, and answers 204. Its `Content-Type` must be the type
 *   its `originalImage` was named for. 409 once the render is published. Audited as
 *   `render.image`.
 * - `GET /{id}/image`: an unpublished render's staged image. 404 once it is published (its
 *   image is then on the CDN) or before one was uploaded.
 */
export const renders = createRouter();

renders.use('*', requireSession());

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

/** The body of `DELETE /{id}`: the slug of the render being deleted, as the user typed it. */
const renderDelete = z.object({
    slug: z.string().trim().min(1),
});

/** Sets up a render audit, such as `render.update`, under the signed-in session's user. */
async function renderAudit(
    c: Context<AppEnv>,
    action:
        'render.create' | 'render.update' | 'render.delete' | 'render.image',
): Promise<Audit> {
    const { session } = c.get('adminSession')!;
    return new Audit({
        db: await useAdminDatabase(c),
        userId: session.user_id,
        username: session.username,
        action,
        ...requestMeta(c),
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
        originalImage: `${slug}.${RENDER_IMAGE_TYPES[image.contentType]}`,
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
    const result = await deleteRender(db, id.data, body.data.slug);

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

    await audit.record('success', { id: id.data, slug: body.data.slug });
    return c.body(null, 204);
});

renders.put('/:id/image', async (c) => {
    const id = renderId.safeParse(c.req.param('id'));
    if (!id.success) return c.json<ErrorResponse>({ error: 'Not found' }, 404);

    const audit = await renderAudit(c, 'render.image');
    const db = await useAdminDatabase(c);
    const render = await getRender(db, id.data);
    if (!render) return c.json<ErrorResponse>({ error: 'Not found' }, 404);

    // A published render's files have moved to its CDN folder, out of staging
    if (render.basePath !== null) {
        await audit.record('failure', { reason: 'published', id: id.data });
        return c.json<ErrorResponse>(
            { error: "A published render's image can't be replaced." },
            409,
        );
    }

    const contentType = c.req.header('Content-Type')?.split(';')[0]?.trim();
    const expected = imageType(render.originalImage);
    if (contentType !== expected) {
        await audit.record('failure', {
            reason: 'wrong_type',
            id: id.data,
            contentType,
        });
        return c.json<ErrorResponse>(
            { error: `This render's image must be ${expected ?? 'an image'}.` },
            415,
        );
    }

    // R2 needs the length up front to take a stream, and it caps what passes through
    const size = Number(c.req.header('Content-Length'));
    const body = c.req.raw.body;
    if (!Number.isSafeInteger(size) || size <= 0 || body === null) {
        await audit.record('failure', { reason: 'no_length', id: id.data });
        return c.json<ErrorResponse>(
            { error: 'Choose an image to upload.' },
            411,
        );
    }
    if (size > RENDER_IMAGE_MAX_BYTES) {
        await audit.record('failure', {
            reason: 'too_large',
            id: id.data,
            size,
        });
        return c.json<ErrorResponse>(
            {
                error: `The image is too large; the limit is ${RENDER_IMAGE_MAX_BYTES / 1024 / 1024} MB.`,
            },
            413,
        );
    }

    const key = stagingKey(render);
    const first = (await c.env.ASSETS_BUCKET.head(key)) === null;
    await c.env.ASSETS_BUCKET.put(key, body, {
        httpMetadata: { contentType },
    });
    // TODO: once the preview and thumbnail workers exist, start them here when `first` is true,
    //       so they make the staged image's preview and thumbnail beside it

    await audit.record('success', { id: id.data, key, size, first });
    return c.body(null, 204);
});

renders.get('/:id/image', async (c) => {
    const id = renderId.safeParse(c.req.param('id'));
    if (!id.success) return c.json<ErrorResponse>({ error: 'Not found' }, 404);

    const db = await useAdminDatabase(c);
    const render = await getRender(db, id.data);
    if (!render || render.basePath !== null) {
        return c.json<ErrorResponse>({ error: 'Not found' }, 404);
    }

    const object = await c.env.ASSETS_BUCKET.get(stagingKey(render), {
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
});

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

/** The content type a render's image name was given for, or `undefined` for another name. */
function imageType(originalImage: string): string | undefined {
    const extension = originalImage.slice(originalImage.lastIndexOf('.') + 1);
    if (extension === 'jpeg') return 'image/jpeg';
    return Object.entries(RENDER_IMAGE_TYPES).find(
        ([, saved]) => saved === extension,
    )?.[0];
}

/** Where an unpublished render's image waits in R2, under its id. */
function stagingKey(render: RenderResponse): string {
    return `${RENDER_STAGING_PREFIX}${render.id}/${render.originalImage}`;
}
