import { createRouter } from '../lib/router.ts';

/**
 * The public `/v1` route tree, mounted by `createApp`. CORS for Sedaia sites is applied
 * to every `/v1` path in `app.ts`.
 *
 * Define each route with `createRoute()` from `@hono/zod-openapi` and register it with
 * `v1.openapi(route, handler)` so it appears in `/v1/openapi.json`. Add
 * `publicCacheHeaders()` as route middleware on cacheable catalog routes. Group larger
 * areas in their own router (e.g. `routes/products.ts`) and mount it with `v1.route()`.
 *
 * Routes must be registered before `createApp()` mounts this router.
 */
export const v1 = createRouter();
