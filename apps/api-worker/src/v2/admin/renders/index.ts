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
    requireSession,
    useAdminDatabase,
} from '~/v2/admin/lib';
import { getRender, listRenders, listRenderTags, updateRender } from './sql';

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

/** Sets up the `render.update` audit under the signed-in session's user. */
async function renderAudit(c: Context<AppEnv>): Promise<Audit> {
    const { session } = c.get('adminSession')!;
    return new Audit({
        db: await useAdminDatabase(c),
        userId: session.user_id,
        username: session.username,
        action: 'render.update',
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

    const audit = await renderAudit(c);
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
