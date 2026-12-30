import { createRoute } from '@hono/zod-openapi';
import { ApiTags } from '~/lib/openapi';
import { jsonResponse } from '~/lib/responses';
import { createRouter } from '~/lib/router';
import { HealthResponseSchema } from '~/v1/schemas';

/** `/v1/health`; never cached, so it always reflects the running Worker. */
export const health = createRouter().openapi(
    createRoute({
        method: 'get',
        path: '/health',
        operationId: 'get-health',
        tags: [ApiTags.HEALTH],
        summary: 'Check that the API is running.',
        responses: {
            200: jsonResponse(
                HealthResponseSchema,
                'The API is accepting requests.',
            ),
        },
    }),
    (c) => c.json({ status: 'ok' }, 200),
);
