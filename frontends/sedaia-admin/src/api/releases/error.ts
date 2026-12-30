import { ApiError, errorMessage } from '@sedaia/api';
import type { ReleaseErrorResponse } from '~/types';

/**
 * The message to show for a failed release call: the API's own when it gave one. Release routes
 * refuse with `{ code, message }`; the guards' 403s (`Confirmation required`) keep `{ error }`.
 */
export function releaseErrorMessage(error: unknown): string {
    return apiRefusal(error) ?? errorMessage(error);
}

/** A failed call's error, as an `Error` with the API's own message when it gave one. */
export function withReleaseMessage(error: unknown): unknown {
    const message = apiRefusal(error);
    return message === undefined ? error : new Error(message, { cause: error });
}

/** The refusal code a failed release call answered with, or `undefined`. */
export function releaseErrorCode(
    error: unknown,
): ReleaseErrorResponse['code'] | undefined {
    const cause = error instanceof ApiError ? error : apiCause(error);
    const body = cause?.body as Partial<ReleaseErrorResponse> | undefined;
    return typeof body?.code === 'string' ? body.code : undefined;
}

/**
 * The details a refusal carries beyond its message, one line each, to show under it: the builds
 * without a verified file (`not_publishable`) or whose file changed since (`file_changed`), the CDN paths already taken (`object_exists`), or
 * what an upload declared against what was stored (`size_mismatch`, `hash_mismatch`).
 */
export function releaseErrorDetails(error: unknown): string[] {
    const cause = error instanceof ApiError ? error : apiCause(error);
    const body = cause?.body as Partial<ReleaseErrorResponse> | undefined;
    switch (body?.code) {
        case 'not_publishable':
            return (body.builds ?? []).map((key) => `No verified file: ${key}`);
        case 'file_changed':
            return (body.builds ?? []).map(
                (key) => `Changed since it was verified: ${key}`,
            );
        case 'object_exists':
            return (body.paths ?? []).map(
                (path) => `Already on the CDN: ${path}`,
            );
        case 'size_mismatch':
        case 'hash_mismatch':
            return body.expected === undefined || body.actual === undefined
                ? []
                : [`Declared: ${body.expected}`, `Stored: ${body.actual}`];
        default:
            return [];
    }
}

function apiCause(error: unknown): ApiError | undefined {
    return error instanceof Error && error.cause instanceof ApiError
        ? error.cause
        : undefined;
}

/** The text an `ApiError`'s body carries, which can be shown as-is, or `undefined`. */
function apiRefusal(error: unknown): string | undefined {
    if (!(error instanceof ApiError)) return undefined;
    const body = error.body as
        (Partial<ReleaseErrorResponse> & { error?: unknown }) | undefined;
    if (typeof body?.message === 'string') return body.message;
    return typeof body?.error === 'string' ? body.error : undefined;
}
