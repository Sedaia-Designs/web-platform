/**
 * The `?redirect=` target to send a user to after signing in, when it is a path on this site:
 * it starts with a single `/`, not `//` or `/\` (both of which browsers read as another host).
 * Anything else, including a missing value, gives `undefined`, which blocks open redirects.
 *
 * Control characters are refused too, because the URL parser strips tabs and newlines, which
 * would turn `/\t/evil.example` into `//evil.example`.
 */
export function safeRedirect(value: unknown): string | undefined {
    if (typeof value !== 'string') return undefined;
    if (!value.startsWith('/')) return undefined;
    if (value[1] === '/' || value[1] === '\\') return undefined;
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u001f\u007f]/.test(value)) return undefined;
    return value;
}

/** The page to come back to after signing in again: the current path and query. */
export function returnPath(location: {
    pathname: string;
    search: string;
}): string {
    return location.pathname + location.search;
}
