# Sedaia API (Cloudflare Workers)

TypeScript replacement for the Ktor API in [`apps/api`](../api), running on Cloudflare Workers with [Hono](https://hono.dev), [`@hono/zod-openapi`](https://github.com/honojs/middleware/tree/main/packages/zod-openapi) and Postgres (Neon) through [Hyperdrive](https://developers.cloudflare.com/hyperdrive/).

The public `/v1` routes are ported from Ktor with the same paths, operation IDs, response bodies, errors and cache headers. `/v2` is empty and handwritten only.

## Layout

| Path                        | Purpose                                                                                   |
| --------------------------- | ----------------------------------------------------------------------------------------- |
| `src/index.ts`              | Worker entry point                                                                        |
| `src/app.ts`                | `createApp()`: logger, database cleanup, `/v1` CORS, the route trees and error handlers   |
| `src/env.ts`                | `AppEnv`, the Hono environment (bindings and per-request variables)                       |
| `src/v1/index.ts`           | The public `/v1` router: health, products and creations                                   |
| `src/v1/routes/`            | `health.ts`, `products/sacr.ts`, `products/blender-development.ts` and `creations.ts`     |
| `src/v1/schemas.ts`         | Zod response schemas; catalog rows are parsed through them                                |
| `src/v1/catalogs/`          | Catalog source interfaces and the database-view implementation                            |
| `src/v2/index.ts`           | The `/v2` router. **Handwritten only, no LLM assistance.**                                |
| `src/lib/router.ts`         | `createRouter()`: an `OpenAPIHono` whose validation failures answer `invalid_request`     |
| `src/lib/errors.ts`         | `ErrorResponseSchema` and the `ApiException` classes routes throw                         |
| `src/lib/error-handler.ts`  | Maps exceptions and unknown routes to `ErrorResponse` JSON                                |
| `src/lib/cors.ts`           | `allowOrigins(policy)` and `publicCors` (Sedaia sites and local dev servers)              |
| `src/lib/cache-headers.ts`  | `publicCacheHeaders()`: `Cache-Control` and `CDN-Cache-Control` on successful GETs        |
| `src/lib/database.ts`       | `useDatabase(c)`: a per-request `pg` client through Hyperdrive, closed after the response |
| `src/lib/openapi.ts`        | `ApiTags` and the document served at `/v1/openapi.json`                                   |
| `src/lib/responses.ts`      | OpenAPI response helpers: JSON, `ErrorResponse`, plain text and redirects                 |
| `src/test/fixtures.ts`      | Test-only fake catalogs and sample data, mirroring the Kotlin tests                       |
| `scripts/smoke.py`          | Post-deployment contract check, ported from `apps/api`                                    |
| `wrangler.jsonc`            | Worker configuration and bindings                                                         |
| `worker-configuration.d.ts` | Generated binding and runtime types; regenerate with `nx run api-worker:types`            |

## Ktor equivalents

| Ktor                              | Here                                                                                                                          |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `StatusPages` + exception classes | `errorHandler`, `notFoundHandler` and `ApiException` subclasses (same codes)                                                  |
| `configureCrossOrigin()`          | `publicCors` on `/v1/*`; build route-scoped policies with `allowOrigins()`                                                    |
| `PublicCacheHeaders` plugin       | `publicCacheHeaders()` middleware (same defaults)                                                                             |
| HikariCP + `readSecret(...)`      | `useDatabase(c)`; the connection string lives in the Hyperdrive config                                                        |
| `configureApi(sacrCatalog = ...)` | `createApp({ catalogs })`; handlers read `c.var.catalogs`                                                                     |
| `SACR_CDN_ORIGIN` etc.            | One `ASSETS_ORIGIN` var in `wrangler.jsonc`                                                                                   |
| `.operation(id, tag)` + KDoc      | `createRoute({ operationId, tags, summary, description, ... })`                                                               |
| `openApiRoute()`                  | `registerOpenApiDocument()`                                                                                                   |
| `CachedValue` (in-memory, 5 min)  | Not ported. Worker memory is short-lived per isolate; use Hyperdrive's query cache, the CDN headers, or the Workers Cache API |

## Writing a route

Register routes with `openapi()` on a router from `createRouter()` so they are validated and documented, and mount that router from `src/v1/index.ts`. `src/v1/routes/creations.ts` is the shortest complete example. The pattern:

- Define the route with `createRoute({ method, path, operationId, tags, summary, request, responses })`, using `jsonResponse`, `errorResponse`, `textResponse` and `redirectResponse` from `src/lib/responses.ts`. Operation IDs are stable kebab-case; the docs app uses them as page URLs.
- Read data through a catalog source on `c.var.catalogs`, or through `useDatabase(c)` with parameterized queries, so tests can run without a database.
- Throw `InvalidRequestException` or `ResourceNotFoundException` for 400s and 404s; the error handler writes the `ErrorResponse`.
- Add `publicCacheHeaders()` (as router or route middleware) to cacheable responses.
- Register a static segment such as `/{branch}/latest` before a parameter in the same position (`/{branch}/{major}`); Hono matches routes in registration order.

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
5. `npx nx run api-worker:smoke --url=https://sedaia-api.<account>.workers.dev` checks health, both catalogs, the latest routes, download redirects and checksums against the real database.
6. Add the custom domain to `wrangler.jsonc` (`"routes": [{ "pattern": "api.sedaia-designs.org", "custom_domain": true }]`) after removing the App Engine mapping for `api.sedaia-designs.org`, deploy again, and rerun the smoke check against it.

Still to port from `apps/api`: the OpenAPI snapshot that the docs app reads (`apps/api/openapi.json`) and the GitHub deploy workflow (Wrangler with a `CLOUDFLARE_API_TOKEN` secret instead of Google OIDC).
