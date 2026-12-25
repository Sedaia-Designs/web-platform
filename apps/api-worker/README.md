# Sedaia API (Cloudflare Workers)

The public Sedaia API at `https://api.sedaia-designs.org`, running on Cloudflare Workers with [Hono](https://hono.dev), [`@hono/zod-openapi`](https://github.com/honojs/middleware/tree/main/packages/zod-openapi) and Postgres (Neon) through [Hyperdrive](https://developers.cloudflare.com/hyperdrive/).

The `/v1` routes were ported from the retired Ktor API (archived under the `archive/ktor-api` Git tag) with the same paths, operation IDs, response bodies, errors and cache headers. `/v2` holds the admin app's routes (`/v2/health` and the `/v2/admin` auth routes, with credentialed CORS); it is not part of the public OpenAPI document. `/v2/ci` takes a project's CI key instead of a session, so a Forgejo Actions workflow can send releases; see [Publishing releases from CI](docs/ci-publishing.md).

## Layout

| Path                        | Purpose                                                                                                                  |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `src/index.ts`              | Worker entry point                                                                                                       |
| `src/app.ts`                | `createApp()`: logger, database cleanup, `/v1` CORS, the route trees and error handlers                                  |
| `src/env.ts`                | `AppEnv`, the Hono environment (bindings and per-request variables)                                                      |
| `src/v1/index.ts`           | The public `/v1` router: health, products and creations                                                                  |
| `src/v1/routes/`            | `health.ts`, `products/sacr.ts`, `products/blender-development.ts` and `creations.ts`                                    |
| `src/v1/schemas.ts`         | Zod response schemas; catalog rows are parsed through them                                                               |
| `src/v1/catalogs/`          | Catalog source interfaces and the database-view implementation                                                           |
| `src/v2/index.ts`           | The `/v2` router                                                                                                         |
| `src/v2/admin/`             | `/v2/admin` routes, their credentialed CORS policy (`adminCors`), and the session guards and SQL in `lib/`               |
| `src/v2/ci/`                | `/v2/ci` routes for CI keys (`whoami`, releases, uploads, publish), with the key checks, limits and target in `lib/`     |
| `src/lib/router.ts`         | `createRouter()`: an `OpenAPIHono` whose validation failures answer `invalid_request`                                    |
| `src/lib/errors.ts`         | `ErrorResponseSchema` and the `ApiException` classes routes throw                                                        |
| `src/lib/error-handler.ts`  | Maps exceptions and unknown routes to `ErrorResponse` JSON                                                               |
| `src/lib/cors.ts`           | `allowOrigins(policy)` and `publicCors` (Sedaia sites and local dev servers)                                             |
| `src/lib/cache-headers.ts`  | `publicCacheHeaders()`: `Cache-Control` and `CDN-Cache-Control` on successful GETs                                       |
| `src/lib/database/`         | `useDatabase(c)`: a per-request `pg` client through Hyperdrive; `closeDatabase` middleware ends it after the response    |
| `src/lib/openapi.ts`        | `ApiTags` and the document served at `/v1/openapi.json`                                                                  |
| `src/lib/responses.ts`      | OpenAPI response helpers: JSON, `ErrorResponse`, plain text and redirects                                                |
| `src/test/fixtures.ts`      | Test-only fake catalogs and sample data, mirroring the Kotlin tests                                                      |
| `src/test/workers.ts`       | Test-only in-memory R2 bucket and `FixedLengthStream` / `crypto.DigestStream` stand-ins                                  |
| `scripts/smoke.py`          | Post-deployment contract check against a live URL                                                                        |
| `scripts/ci-publish.mjs`    | Dependency-free Node script a CI job runs to send a release through `/v2/ci`; see [CI publishing](docs/ci-publishing.md) |
| `openapi.json`              | Committed OpenAPI snapshot the docs app renders; regenerate with `nx run api-worker:openapi`                             |
| `wrangler.jsonc`            | Worker configuration and bindings                                                                                        |
| `worker-configuration.d.ts` | Generated binding and runtime types; regenerate with `nx run api-worker:types`                                           |

## Ported from Ktor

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

## Accounts, invites and email

User management is under `/v2/admin/users`, for sudoers and root. Every write also needs a passkey step-up.

| Route                               | What it does                                                                                              |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `GET /v2/admin/users`               | Every account, with its latest invite's state                                                             |
| `POST /v2/admin/users`              | `{ username, displayName, email, role }`: creates an account with no usable password and emails an invite |
| `POST /v2/admin/users/:id/invite`   | Replaces the invite of an account that isn't set up, and emails it                                        |
| `DELETE /v2/admin/users/:id/invite` | Revokes the open invite                                                                                   |
| `POST /v2/admin/users/:id/disable`  | Disables the account, revoking its sessions and open invite; not root or yourself                         |
| `POST /v2/admin/users/:id/enable`   | Enables it again                                                                                          |
| `POST /v2/admin/login/invite`       | `{ token }`: uses up an invite and starts account setup (no session needed)                               |

An invite link is `<WEBAUTHN_ORIGIN>/invite#<token>`, works once and lasts 24 hours. Only the token's hash is stored. If the email fails to send, the account and invite are kept and the response says `emailSent: false`. Every refused token answers the same 401, with the reason only in the audit log.

The `/v2/admin/account` routes email the user a security notice when:

- the password changes (one email, which also says the other sessions were signed out);
- a passkey is added or removed;
- the other sessions are signed out, if there were any;
- the email address changes (`POST /v2/admin/account/email`, `{ email }`, behind a password confirmation): one notice to the old address, if there was one, and one to the new address. Neither email names an address.

Accounts without an email address, such as root, get none, and account setup sends none. A notice that fails to send is logged by kind and error code, and never fails the request.

### Avatars

An account can have one profile picture. `admin.users.avatar_key` (migration `019`) holds its R2 key in the asset bucket, always `avatars/<user id>/<name>.<ext>` (`avif`, `png`, `jpg` or `webp`). The database refuses any other shape, and any other account's folder. `GET /v2/admin/account`, `GET /v2/admin/session` and `GET /v2/admin/users` answer it as `avatarUrl`, on `ASSETS_ORIGIN`, or `null`.

Nothing sets it yet. An upload route only has to:

1. check the content type with `isAvatarImageType` and the size against `AVATAR_MAX_BYTES`;
2. put the file at a new `avatarKey(userId, type)` through `ASSETS_BUCKET`;
3. call `setAvatarKey(db, userId, key)` (`null` removes the picture), which answers the key it replaced;
4. delete that old key from the bucket once the update commits.

Each upload gets a new random name, so the CDN never needs a purge. Update the panel's [privacy notice](../sedaia-admin/src/pages/public/Privacy.tsx) when uploads ship.

Email goes through [Cloudflare Email Sending](https://developers.cloudflare.com/email-service/), using the `EMAIL` `send_email` binding and the `EMAIL_FROM` var (`no-reply@admin.sedaia-designs.org`) in `wrangler.jsonc`. Before real emails can be sent, `admin.sedaia-designs.org` must be onboarded in the Email Sending dashboard. `wrangler dev` only simulates sends: it logs each email and saves its text and HTML to local files.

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
2. Run `npx nx run api-worker:dev`. The Worker listens on port 8080, where the Business, Portfolio and Admin dev proxies already point.

## Checks

```sh
npx nx run api-worker:typecheck
npx nx run api-worker:test        # Vitest in Node through app.request()
npx nx run api-worker:test-db     # *.db.test.ts against the local dev database (needs Docker)
npx nx run api-worker:eslint:lint
npx nx run api-worker:build       # wrangler deploy --dry-run, bundles to dist/
npx nx run api-worker:openapi     # regenerate openapi.json after changing a route
```

`*.db.test.ts` files run against a real PostgreSQL and are skipped unless `TEST_DATABASE_URL` points at a local one. `test-db` starts the dev container and applies the migrations first (`database:dev-migrate`). `src/v2/admin/releases/flow.db.test.ts` takes a release through its whole life, from create, upload and publish to the RC build, Latest, deletion and restore, connecting as `sedaia_admin_api` so the grants are checked too. It creates its own project, account and session and removes them afterwards.

The tests do not use `@cloudflare/vitest-pool-workers`, because it supports only Vitest 4 and the workspace is on Vitest 5. Switch once it supports Vitest 5.

## Deployment

The Worker `sedaia-api` serves `api.sedaia-designs.org` as a Cloudflare custom domain; `workers.dev` is disabled. Wrangler owns the domain's DNS record and certificate, so do not add an `api` record to the zone by hand.

```sh
npx wrangler login                                          # once per machine
npx nx run api-worker:deploy                                # runs test and typecheck first
npx nx run api-worker:smoke --url=https://api.sedaia-designs.org
```

The smoke check covers health, both catalogs, the latest routes, download redirects and checksums against the production database. To undo a bad deploy, run `npx wrangler rollback` from this directory.

Hyperdrive config `sedaia-neon` (ID in `wrangler.jsonc`) holds the Neon connection string. Point it at Neon's direct host, not the `-pooler` one, because Hyperdrive pools connections itself. Change it with `npx wrangler hyperdrive update <id> --connection-string="..."`; no redeploy is needed. After changing bindings or vars in `wrangler.jsonc`, run `npx nx run api-worker:types`.

Still to do: a GitHub deploy workflow (Wrangler with a `CLOUDFLARE_API_TOKEN` secret).
