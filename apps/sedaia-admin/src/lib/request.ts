import { errorMessage } from '@sedaia/api/solid';
import type { Accessor } from 'solid-js';

/**
 * The error text of a request's last failed run, or `undefined` while it has none.
 *
 * @param request The request, such as one from `createRequest`.
 * @param format Turns what the run rejected with into text; `renderErrorMessage` keeps the API's
 *     own refusal text for render calls.
 */
export function requestError(
    request: { error: Accessor<unknown> },
    format: (cause: unknown) => string = errorMessage,
): Accessor<string | undefined> {
    return () => {
        const cause = request.error();
        return cause === undefined ? undefined : format(cause);
    };
}
