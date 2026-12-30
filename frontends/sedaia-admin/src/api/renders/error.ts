import { ApiError, errorMessage } from '@sedaia/api';
import type { ErrorResponse } from '@sedaia/types/api/v2/responses';

/** The message to show for a failed render call: the API's own when it gave one. */
export function renderErrorMessage(error: unknown): string {
    return apiRefusal(error) ?? errorMessage(error);
}

/** A failed call's error, as an `Error` with the API's own message when it gave one. */
export function withApiMessage(error: unknown): unknown {
    const message = apiRefusal(error);
    return message === undefined ? error : new Error(message, { cause: error });
}

/** The `error` an `ApiError`'s body carries, which can be shown as-is, or `undefined`. */
function apiRefusal(error: unknown): string | undefined {
    if (!(error instanceof ApiError)) return undefined;
    const body = error.body as Partial<ErrorResponse> | undefined;
    return typeof body?.error === 'string' ? body.error : undefined;
}
