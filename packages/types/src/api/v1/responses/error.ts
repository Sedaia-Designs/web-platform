/**
 * Machine-readable error kind: `invalid_request` (400), `not_found` (404),
 * `internal_error` (500), `not_implemented` (501) or `upstream_error` (502).
 */
export type ErrorCode =
    | 'invalid_request'
    | 'not_found'
    | 'internal_error'
    | 'not_implemented'
    | 'upstream_error';

/** The body of every `/v1` error response. */
export interface ErrorResponse {
    code: ErrorCode;
    /** Human-readable explanation. Do not parse it; it can change. */
    message: string;
}
