# Sedaia API (Cloudflare Workers)

TypeScript replacement for the Ktor API in [`apps/api`](../api), running on Cloudflare Workers with [Hono](https://hono.dev), [`@hono/zod-openapi`](https://github.com/honojs/middleware/tree/main/packages/zod-openapi) and Postgres (Neon) through [Hyperdrive](https://developers.cloudflare.com/hyperdrive/).

This project holds the framework only. The `/v1` and `/v2` routes are still to be written.

## Layout

| Path                        | Purpose                                                                                   |
| --------------------------- | ----------------------------------------------------------------------------------------- |
| `src/index.ts`              | Worker entry point                                                                        |
| `src/app.ts`                | `createApp()`: logger, database cleanup, `/v1` CORS, the route trees and error handlers   |
| `src/env.ts`                | `AppEnv`, the Hono environment (bindings and per-request variables)                       |
| `src/v1/index.ts`           | The public `/v1` router                                                                   |
| `src/v2/index.ts`           | The `/v2` router. **Handwritten only, no LLM assistance.**                                |
| `src/lib/router.ts`         | `createRouter()`: an `OpenAPIHono` whose validation failures answer `invalid_request`     |
| `src/lib/errors.ts`         | `ErrorResponseSchema` and the `ApiException` classes routes throw                         |
| `src/lib/error-handler.ts`  | Maps exceptions and unknown routes to `ErrorResponse` JSON                                |
| `src/lib/cors.ts`           | `allowOrigins(policy)` and `publicCors` (Sedaia sites and local dev servers)              |
| `src/lib/cache-headers.ts`  | `publicCacheHeaders()`: `Cache-Control` and `CDN-Cache-Control` on successful GETs        |
| `src/lib/database.ts`       | `useDatabase(c)`: a per-request `pg` client through Hyperdrive, closed after the response |
| `src/lib/openapi.ts`        | `ApiTags` and the document served at `/v1/openapi.json`                                   |
| `wrangler.jsonc`            | Worker configuration and bindings                                                         |
| `worker-configuration.d.ts` | Generated binding and runtime types; regenerate with `nx run api-worker:types`            |

## Ktor equivalents

| Ktor                              | Here                                                                                                                          |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `StatusPages` + exception classes | `errorHandler`, `notFoundHandler` and `ApiException` subclasses (same codes)                                                  |
| `configureCrossOrigin()`          | `publicCors` on `/v1/*`; build route-scoped policies with `allowOrigins()`                                                    |
| `PublicCacheHeaders` plugin       | `publicCacheHeaders()` middleware (same defaults)                                                                             |
| HikariCP + `readSecret(...)`      | `useDatabase(c)`; the connection string lives in the Hyperdrive config                                                        |
| `.operation(id, tag)` + KDoc      | `createRoute({ operationId, tags, summary, description, ... })`                                                               |
| `openApiRoute()`                  | `registerOpenApiDocument()`                                                                                                   |
| `CachedValue` (in-memory, 5 min)  | Not ported. Worker memory is short-lived per isolate; use Hyperdrive's query cache, the CDN headers, or the Workers Cache API |

## Writing a route

Register routes with `openapi()` so they are validated and documented:

```ts
import { createRoute, z } from '@hono/zod-openapi';
import { publicCacheHeaders } from '../lib/cache-headers.ts';
import { useDatabase } from '../lib/database.ts';
import {
    ErrorResponseSchema,
    ResourceNotFoundException,
} from '../lib/errors.ts';
import { ApiTags } from '../lib/openapi.ts';

const route = createRoute({
    method: 'get',
    path: '/example/{id}',
    operationId: 'get-example',
    tags: [ApiTags.HEALTH],
    middleware: [publicCacheHeaders()] as const,
    request: { params: z.object({ id: z.string() }) },
    responses: {
        200: {
            description: 'Found',
            content: {
                'application/json': { schema: z.object({ id: z.string() }) },
            },
        },
        404: {
            description: 'Not found',
            content: { 'application/json': { schema: ErrorResponseSchema } },
        },
    },
});

v1.openapi(route, async (c) => {
    const { id } = c.req.valid('param');
    const db = await useDatabase(c);
    const { rows } = await db.query({
        text: 'SELECT id FROM example WHERE id = $1',
        values: [id],
    });
    if (!rows[0]) throw new ResourceNotFoundException(`No example ${id}`);
    return c.json({ id: rows[0].id }, 200);
});
```

Routes must be registered on `v1` (or `v2`) before `createApp()` mounts them, so put each area in its own module and import it from `src/v1/index.ts`.

Hyperdrive caches read queries for 60 seconds by default. Change `max_age` on the Hyperdrive config, or disable caching for queries that must be fresh.

## Local development

1. Copy `.env.example` to `.env` and point `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` at a local Postgres or a Neon dev branch. `wrangler dev` will not start without it.
2. Run `npx nx run api-worker:dev`. The Worker listens on port 8080, where the Business, Portfolio and Admin dev proxies already point, so stop the Ktor API first.

## Checks

```sh
npx nx run api-worker:typecheck
npx nx run api-worker:test        # Vitest in Node through app.request()
npx nx run api-worker:eslint:lint
npx nx run api-worker:build       # wrangler deploy --dry-run, bundles to dist/
```

The tests do not use `@cloudflare/vitest-pool-workers`, because it supports only Vitest 4 and the workspace is on Vitest 5. Switch once it supports Vitest 5.

## First deployment

Nothing has been deployed yet. To set it up:

1. `npx wrangler login`
2. `npx wrangler hyperdrive create sedaia-neon --connection-string="<Neon direct (non-pooled) connection string>"`. Hyperdrive does its own pooling, so use Neon's direct host rather than the `-pooler` one.
3. Put the printed ID in `wrangler.jsonc` (`hyperdrive[0].id`), then run `npx nx run api-worker:types`.
4. `npx nx run api-worker:deploy` publishes to `sedaia-api.<account>.workers.dev`.
5. When the routes match the Ktor API, add a custom domain to `wrangler.jsonc` (`"routes": [{ "pattern": "api.sedaia-designs.org", "custom_domain": true }]`) and remove the App Engine mapping.

Still to port from `apps/api`: the routes, the OpenAPI snapshot test (`openapi.json`), the `scripts/smoke.py` checks, and the GitHub deploy workflow (Wrangler with a `CLOUDFLARE_API_TOKEN` secret instead of Google OIDC).
