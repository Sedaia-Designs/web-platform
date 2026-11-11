// Typed handlers for the admin API served by the Ktor API under `/v2/admin`. In development the
// Vite proxy forwards `/v2` to the local API; in production vercel.json rewrites it to
// api.sedaia-designs.org, so requests stay same-origin and session cookies belong to this site.

const API_URL = '/v2/admin';

function api(route?: string) {
    if (route == undefined) return API_URL;
    return `${API_URL}${route}`;
}

export interface AdminResponse {
    message: string;
}

/**
 * Reads a response body as an `AdminResponse`. JSON bodies are returned as-is; plain-text bodies
 * (Ktor sends `call.respond(String)` as `text/plain`) are wrapped in `{ message }`.
 */
async function readAdminResponse(res: Response): Promise<AdminResponse> {
    if (res.headers.get('Content-Type')?.includes('application/json')) {
        return (await res.json()) as AdminResponse;
    }
    return { message: await res.text() };
}

/** GET /v2/admin/auth — the placeholder admin route used to test the plumbing. */
export async function fetchAdminStatus(): Promise<AdminResponse> {
    // Admin data must never come from a cache
    const res = await fetch(api('/auth'), { cache: 'no-store' });
    if (!res.ok)
        throw new Error(`Could not reach the admin API: ${res.status}`);
    return readAdminResponse(res);
}
