import { createRoute, z } from '@hono/zod-openapi';
import { publicCacheHeaders } from '../../lib/cache-headers.ts';
import { InvalidRequestException } from '../../lib/errors.ts';
import { ApiTags } from '../../lib/openapi.ts';
import { errorResponse, jsonResponse } from '../../lib/responses.ts';
import { createRouter } from '../../lib/router.ts';
import { RenderCatalogEntrySchema } from '../schemas.ts';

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
            const raw = c.req.valid('param').n;
            // Accepts what Kotlin's toIntOrNull() did: an optional sign, then digits within Int range.
            const n = /^[+-]?[0-9]+$/.test(raw) ? Number(raw) : NaN;
            if (!Number.isSafeInteger(n) || n < 0 || n > 2_147_483_647) {
                throw new InvalidRequestException(
                    'n must be a nonnegative integer',
                );
            }
            const sorted = (await c.var.catalogs.renders.renders()).toSorted(
                (a, b) =>
                    a.publishDate < b.publishDate
                        ? 1
                        : a.publishDate > b.publishDate
                          ? -1
                          : 0,
            );
            return c.json(sorted.slice(0, n), 200);
        },
    );
