import { z } from '@hono/zod-openapi';
import { ErrorResponseSchema } from './errors.ts';

/** An OpenAPI JSON response whose body matches `schema`. */
export function jsonResponse<T extends z.ZodType>(
    schema: T,
    description: string,
) {
    return { description, content: { 'application/json': { schema } } };
}

/** An OpenAPI `ErrorResponse` response. */
export function errorResponse(description: string) {
    return jsonResponse(ErrorResponseSchema, description);
}

/** An OpenAPI plain-text response. */
export function textResponse(description: string) {
    return { description, content: { 'text/plain': { schema: z.string() } } };
}

/** An OpenAPI `302 Found` response with a `Location` header. */
export function redirectResponse(description: string) {
    return {
        description,
        headers: z.object({
            Location: z.string().openapi({ description: 'Target URL.' }),
        }),
    };
}
