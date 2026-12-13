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
