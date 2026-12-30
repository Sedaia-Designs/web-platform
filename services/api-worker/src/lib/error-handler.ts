import type { ErrorHandler, NotFoundHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { AppEnv } from '~/env';
import type { ErrorResponse } from '@sedaia/types/api/v1/responses';
import { ApiException } from './errors.ts';

export const notFoundHandler: NotFoundHandler<AppEnv> = (c) =>
    c.json<ErrorResponse>(
        { code: 'not_found', message: 'API route not found' },
        404,
    );

/**
 * Turns a thrown error into a response. `ApiException`s keep their status and message;
 * Hono's own `HTTPException`s (from built-in middleware) keep their response; anything
 * else is logged and answered with a generic 500 that does not leak details.
 */
export const errorHandler: ErrorHandler<AppEnv> = (error, c) => {
    if (error instanceof ApiException) {
        return c.json(error.toResponseBody(), error.status);
    }
    if (error instanceof HTTPException) {
        return error.getResponse();
    }
    console.error(`Unhandled request failure (${error.name})`, error);
    return c.json<ErrorResponse>(
        {
            code: 'internal_error',
            message: 'The request could not be completed',
        },
        500,
    );
};
