import type { RenderCatalogEntry } from '@sedaia/types/api/v2/responses';
import { publicCacheHeaders } from '~/lib/cache-headers';
import { publicCors } from '~/lib/cors';
import { newestFirst, parseRenderCount } from '~/lib/render-catalog';
import { createRouter } from '~/lib/router';

/**
 * The public render catalog under `/v2/creations`, read from the `creation_render_catalog` view:
 * published, not hidden, not deleted, and with a publish date that has arrived. It replaces
 * `/v1/creations`, which reads the legacy `project_renders` table.
 *
 * - `GET /renders`: every render as {@link RenderCatalogEntry}s, newest publish date first
 * - `GET /renders/latest/{n}`: up to `n` of them; 400 when `n` isn't a nonnegative integer
 *
 * Like `/v1`, responses are publicly cacheable and open to the Sedaia sites through CORS.
 */
export const creations = createRouter();
creations.use('*', publicCors);
creations.use('*', publicCacheHeaders());

creations.get('/renders', async (c) =>
    c.json<RenderCatalogEntry[]>(
        await c.var.catalogs.creationRenders.renders(),
    ),
);

creations.get('/renders/latest/:n', async (c) => {
    const n = parseRenderCount(c.req.param('n'));
    const renders = newestFirst(await c.var.catalogs.creationRenders.renders());
    return c.json<RenderCatalogEntry[]>(renders.slice(0, n));
});
