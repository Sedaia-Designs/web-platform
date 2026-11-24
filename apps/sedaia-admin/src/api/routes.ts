// Typed handlers for the admin API served by the API (apps/api-worker) under `/v2/admin`. In development the
// admin app's Vite proxy forwards `/v2` to the local API; in production its vercel.json rewrites
// it to api.sedaia-designs.org, so requests stay same-origin and session cookies belong to the
// admin site.

import { createRoutes } from '@sedaia/api';

export const adminRoute = createRoutes('/v2/admin');
