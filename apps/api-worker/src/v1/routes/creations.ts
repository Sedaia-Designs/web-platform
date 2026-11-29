import { createRoute, z } from '@hono/zod-openapi';
import { publicCacheHeaders } from '~/lib/cache-headers';
import { ApiTags } from '~/lib/openapi';
import { newestFirst, parseRenderCount } from '~/lib/render-catalog';
import { errorResponse, jsonResponse } from '~/lib/responses';
import { createRouter } from '~/lib/router';
import { RenderCatalogEntrySchema } from '~/v1/schemas';

const tags = [ApiTags.CREATIONS];
const renders = z.array(RenderCatalogEntrySchema);

/** `/v1/creations`: every response here is publicly cacheable. */
export const creations = createRouter();
creations.use('*', publicCacheHeaders());

creations
    .openapi(
        createRoute({
            method: 'get',
            path: '/renders',
            operationId: 'list-renders',
            tags,
            summary: 'List every published render, newest first.',
            responses: {
                200: jsonResponse(
                    renders,
                    'Every render, newest publish date first.',
                ),
            },
        }),
        async (c) => c.json(await c.var.catalogs.renders.renders(), 200),
    )
    .openapi(
        createRoute({
            method: 'get',
            path: '/renders/latest/{n}',
            operationId: 'list-latest-renders',
            tags,
            summary: 'List the newest renders.',
            request: {
                params: z.object({
                    n: z.string().openapi({
                        description:
                            'Maximum number of renders to return; zero or greater.',
                        example: '6',
                    }),
                }),
            },
            responses: {
                200: jsonResponse(
                    renders,
                    'Up to n renders, newest publish date first.',
                ),
                400: errorResponse(
                    'The n parameter is not a nonnegative integer.',
                ),
            },
        }),
        async (c) => {
            const n = parseRenderCount(c.req.valid('param').n);
            const sorted = newestFirst(await c.var.catalogs.renders.renders());
            return c.json(sorted.slice(0, n), 200);
        },
    );
