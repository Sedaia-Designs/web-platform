import type {
    ErrorResponse,
    RenderResponse,
} from '@sedaia/types/api/v2/responses';
import { z } from 'zod';
import { createRouter } from '~/lib/router.ts';
import { requireSession, useAdminDatabase } from '~/v2/admin/lib';
import { getRender, listRenders, listRenderTags } from './sql';

/**
 * The render catalog (`creation_renders`), under `/v2/admin/renders`.
 *
 * - `GET /`: every render, as {@link RenderResponse}s, unpublished first and then newest first
 * - `GET /tags`: every tag any render uses, once each and sorted, as a `string[]`
 * - `GET /{id}`: one render, as {@link RenderResponse}. An id that isn't a UUID can't
 *   name a render, so it answers 404 like an unknown one.
 */
export const renders = createRouter();

renders.use('*', requireSession());

const renderId = z.uuid();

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
