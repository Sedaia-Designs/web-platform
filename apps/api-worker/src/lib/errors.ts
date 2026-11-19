import { z } from '@hono/zod-openapi';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

export const ErrorCodeSchema = z.enum([
    'invalid_request',
    'not_found',
    'internal_error',
    'not_implemented',
    'upstream_error',
]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

/**
 * The body of every error response; `errorHandler` maps each exception to its code.
 * Reference it in a route's error responses: `content: { 'application/json': { schema: ErrorResponseSchema } }`.
 */
export const ErrorResponseSchema = z
    .object({
        code: ErrorCodeSchema.openapi({
            description:
                'Machine-readable error kind: `invalid_request` (400), `not_found` (404), ' +
                '`internal_error` (500), `not_implemented` (501) or `upstream_error` (502).',
        }),
        message: z.string().openapi({
            description:
                'Human-readable explanation. Do not parse it; it can change.',
        }),
    })
    .openapi('ErrorResponse', {
        description: 'The body of every error response.',
    });
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;

/**
 * Represents an error raised while handling database-related operations.
 *
 * Captures an HTTP-compatible status, an application-specific error code,
 * and a human-readable message. The exception can be converted into a
 * standardized error response body for API responses.
 *
 * @extends Error
 * @param status - HTTP status code associated with the error.
 * @param code - Application-specific error code identifying the failure.
 * @param message - Human-readable description of the error.
 */
export class DatabaseException extends Error {
    readonly status: ContentfulStatusCode;
    readonly code: ErrorCode;

    constructor(
        status: ContentfulStatusCode,
        code: ErrorCode,
        message: string,
    ) {
        super(message);
        this.name = new.target.name;
        this.status = status;
        this.code = code;
    }

    toResponseBody(): ErrorResponse {
        return { code: this.code, message: this.message };
    }
}

/**
 * Represents an API error that carries an HTTP status, application-specific error code, and message.
 *
 * ApiException is intended for errors that should be translated into structured API error responses.
 * The response body contains the error code and message, while the status is available for response
 * status handling.
 *
 * @param status - HTTP status code associated with the error.
 * @param code - Application-specific error code identifying the failure.
 * @param message - Human-readable description of the error.
 */
export class ApiException extends Error {
    readonly status: ContentfulStatusCode;
    readonly code: ErrorCode;

    constructor(
        status: ContentfulStatusCode,
        code: ErrorCode,
        message: string,
    ) {
        super(message);
        this.name = new.target.name;
        this.status = status;
        this.code = code;
    }

    toResponseBody(): ErrorResponse {
        return { code: this.code, message: this.message };
    }
}

export class InvalidRequestException extends ApiException {
    constructor(message = 'Invalid request') {
        super(400, 'invalid_request', message);
    }
}

export class ResourceNotFoundException extends ApiException {
    constructor(message = 'Not found') {
        super(404, 'not_found', message);
    }
}

export class FeatureNotImplementedException extends ApiException {
    constructor(message = 'Feature not implemented') {
        super(501, 'not_implemented', message);
    }
}

export class UpstreamServiceException extends ApiException {
    constructor(message = 'Upstream provider request failed') {
        super(502, 'upstream_error', message);
    }
}

export class NoSessionException extends DatabaseException {
    constructor(message = 'No Session located') {
        super(401, 'invalid_request', message);
    }
}

export class RevokedSessionException extends DatabaseException {
    constructor(message = 'Session Revoked') {
        super(401, 'invalid_request', message);
    }
}
