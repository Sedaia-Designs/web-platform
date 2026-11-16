// Typed handlers for the admin API served by the API (apps/api-worker) under `/v2/admin`. In development the
// admin app's Vite proxy forwards `/v2` to the local API; in production its vercel.json rewrites
// it to api.sedaia-designs.org, so requests stay same-origin and session cookies belong to the
// admin site.

import { createRoutes, fetchMessage, type ApiMessage } from '@sedaia/api';

const api = createRoutes('/v2/admin');

export type AdminResponse = ApiMessage;

/** GET /v2/admin/auth — the placeholder admin route used to test the plumbing. */
export function fetchAdminStatus(): Promise<AdminResponse> {
    // Admin data must never come from a cache
    return fetchMessage(api('/auth'), 'Could not reach the admin API', {
        cache: 'no-store',
    });
}
