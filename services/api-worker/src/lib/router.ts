import { OpenAPIHono } from '@hono/zod-openapi';
import type { AppEnv } from '~/env';
import type { ErrorResponse } from '@sedaia/types/api/v1/responses';

/**
 * Creates a router whose `openapi()` routes answer a failed request validation with a
 * 400 `ErrorResponse`, like every other error. Use it for the app and each sub-router.
 */
export function createRouter() {
    return new OpenAPIHono<AppEnv>({
        defaultHook: (result, c) => {
            if (result.success) return undefined;
            const issue = result.error.issues[0];
            const where = issue?.path.length ? `${issue.path.join('.')}: ` : '';
            return c.json<ErrorResponse>(
                {
                    code: 'invalid_request',
                    message: `${where}${issue?.message ?? 'Invalid request'}`,
                },
                400,
            );
        },
    });
}
