import type {
    ErrorResponse,
    RenderResponse,
} from '@sedaia/types/api/v2/responses';
import { z } from 'zod';
import type { Context } from 'hono';
import type { AppEnv } from '~/env.ts';
import { createRouter } from '~/lib/router.ts';
import {
    Audit,
    requestMeta,
    requireDangerConfirmed,
    requireSession,
    useAdminDatabase,
} from '~/v2/admin/lib';
import {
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

/** The body of `DELETE /{id}`: the slug of the render being deleted, as the user typed it. */
const renderDelete = z.object({
    slug: z.string().trim().min(1),
});

/** Sets up a render audit, such as `render.update`, under the signed-in session's user. */
async function renderAudit(
    c: Context<AppEnv>,
    action: 'render.update' | 'render.delete',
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
        const issue = body.error.issues[0];
        const where = issue?.path.length ? `${issue.path.join('.')}: ` : '';
        const message = `${where}${issue?.message ?? 'Invalid request'}`;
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
