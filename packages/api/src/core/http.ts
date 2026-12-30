// Framework-agnostic fetch helpers shared by every Sedaia API handler. Handlers request
// same-origin paths (`/v1/...`, `/v2/...`); each app's Vite proxy and its host (vercel.json, or the admin panel's Worker) pass those to
// the API (services/api-worker), so session cookies belong to the requesting site.

/** A non-2xx response from the API. `message` reads `<context>: <status>`. */
export class ApiError extends Error {
    readonly status: number;
    /**
     * The response's parsed JSON body, such as an `ErrorResponse`, or `undefined` when it had
     * none or it wasn't JSON. Untyped: check its shape before reading it.
     */
    readonly body: unknown;

    constructor(context: string, status: number, body?: unknown) {
        super(`${context}: ${status}`);
        this.name = 'ApiError';
        this.status = status;
        this.body = body;
    }
}

/** The body of a route that answers with a message, as JSON `{ message }` or plain text. */
export interface ApiMessage {
    message: string;
}

/**
 * Returns a route builder for one API base path: `route()` is the base path itself and
 * `route('/auth')` appends to it.
 */
export function createRoutes(baseUrl: string) {
    return (route?: string) =>
        route == undefined ? baseUrl : `${baseUrl}${route}`;
}

/** Joins path segments under a base path, URI-encoding each segment. */
export function joinPath(baseUrl: string, ...segments: string[]): string {
    return `${baseUrl}/${segments.map(encodeURIComponent).join('/')}`;
}

/**
 * Fetches a URL and throws an `ApiError` on a non-2xx response, carrying its JSON body when it
 * has one. `context` describes the request for the error message, e.g. "Unable to load the
 * catalog".
 */
export async function request(
    url: string,
    context: string,
    init?: RequestInit,
): Promise<Response> {
    const res = await (init ? fetch(url, init) : fetch(url));
    if (!res.ok) {
        const body: unknown = await res.json().catch(() => undefined);
        throw new ApiError(context, res.status, body);
    }
    return res;
}

/** Fetches a JSON body. The type is trusted, not validated. */
export async function fetchJson<T>(
    url: string,
    context: string,
    init?: RequestInit,
): Promise<T> {
    const res = await request(url, context, init);
    return (await res.json()) as T;
}

/**
 * Reads a response body as an `ApiMessage`. JSON bodies are returned as-is; plain-text bodies
 * (the `/v2/admin` placeholders answer `text/plain`) are wrapped in `{ message }`.
 */
export async function readMessage(res: Response): Promise<ApiMessage> {
    if (res.headers.get('Content-Type')?.includes('application/json')) {
        return (await res.json()) as ApiMessage;
    }
    return { message: await res.text() };
}

/** Fetches a route that answers with a message; see `readMessage`. */
export async function fetchMessage(
    url: string,
    context: string,
    init?: RequestInit,
): Promise<ApiMessage> {
    return readMessage(await request(url, context, init));
}

/** A displayable message for anything a request rejected with. */
export function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
