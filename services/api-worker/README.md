# Sedaia API (Cloudflare Workers)

The public Sedaia API at `https://api.sedaia-designs.org`, running on Cloudflare Workers with [Hono](https://hono.dev), [`@hono/zod-openapi`](https://github.com/honojs/middleware/tree/main/packages/zod-openapi) and Postgres (Neon) through [Hyperdrive](https://developers.cloudflare.com/hyperdrive/).

The `/v1` routes were ported from the retired Ktor API (archived under the `archive/ktor-api` Git tag) with the same paths, operation IDs, response bodies, errors and cache headers. `/v2` holds the admin app's routes (`/v2/health` and the `/v2/admin` auth routes, with credentialed CORS); it is not part of the public OpenAPI document. `/v2/ci` takes a project's CI key instead of a session, so a Forgejo Actions workflow can send releases; see [Publishing releases from CI](docs/ci-publishing.md).

## Layout

| Path                              | Purpose                                                                                                                  |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `src/index.ts`                    | Worker entry point                                                                                                       |
| `src/monitor/`                    | The uptime monitor's [service binding entrypoint](#monitor-entrypoint) and the cron's [heartbeat](#heartbeat) to it      |
| `src/app.ts`                      | `createApp()`: logger, database cleanup, `/v1` CORS, the route trees and error handlers                                  |
| `src/env.ts`                      | `AppEnv`, the Hono environment (bindings and per-request variables)                                                      |
| `src/v1/index.ts`                 | The public `/v1` router: health, products and creations                                                                  |
| `src/v1/routes/`                  | `health.ts`, `products/sacr.ts`, `products/blender-development.ts` and `creations.ts`                                    |
| `src/v1/schemas.ts`               | Zod response schemas; catalog rows are parsed through them                                                               |
| `src/v1/catalogs/`                | Catalog source interfaces and the database-view implementation                                                           |
| `src/v2/index.ts`                 | The `/v2` router                                                                                                         |
| `src/v2/admin/`                   | `/v2/admin` routes, their credentialed CORS policy (`adminCors`), and the session guards and SQL in `lib/`               |
| `src/v2/ci/`                      | `/v2/ci` routes for CI keys (`whoami`, releases, uploads, publish), with the key checks, limits and target in `lib/`     |
| `src/v2/analytics/`               | `POST /v2/analytics/events` from the sites, and the hourly [analytics rollup](#analytics) from Cloudflare into Postgres  |
| `src/lib/cloudflare-analytics.ts` | Analytics Engine SQL API and GraphQL Analytics API queries, for the rollup                                               |
| `src/lib/router.ts`               | `createRouter()`: an `OpenAPIHono` whose validation failures answer `invalid_request`                                    |
| `src/lib/errors.ts`               | `ErrorResponseSchema` and the `ApiException` classes routes throw                                                        |
| `src/lib/error-handler.ts`        | Maps exceptions and unknown routes to `ErrorResponse` JSON                                                               |
| `src/lib/cors.ts`                 | `allowOrigins(policy)` and `publicCors` (Sedaia sites and local dev servers)                                             |
| `src/lib/cache-headers.ts`        | `publicCacheHeaders()`: `Cache-Control` and `CDN-Cache-Control` on successful GETs                                       |
| `src/lib/database/`               | `useDatabase(c)`: a per-request `pg` client through Hyperdrive; `closeDatabase` middleware ends it after the response    |
| `src/lib/openapi.ts`              | `ApiTags` and the document served at `/v1/openapi.json`                                                                  |
| `src/lib/responses.ts`            | OpenAPI response helpers: JSON, `ErrorResponse`, plain text and redirects                                                |
| `src/test/fixtures.ts`            | Test-only fake catalogs and sample data, mirroring the Kotlin tests                                                      |
| `src/test/workers.ts`             | Test-only in-memory R2 bucket and `FixedLengthStream` / `crypto.DigestStream` stand-ins                                  |
| `scripts/smoke.py`                | Post-deployment contract check against a live URL                                                                        |
| `scripts/ci-publish.mjs`          | Dependency-free Node script a CI job runs to send a release through `/v2/ci`; see [CI publishing](docs/ci-publishing.md) |
| `openapi.json`                    | Committed `/v1` OpenAPI snapshot the docs app renders; regenerate with `nx run api-worker:openapi`                       |
| `openapi-v2.json`                 | Committed `/v2` OpenAPI snapshot the docs app renders at `/api/v2/`; regenerated by the same target                      |
| `src/v2/openapi/`                 | The `/v2` document served at `/v2/openapi.json`: its operations (`document.ts`) and response schemas (`schemas.ts`)      |
| `wrangler.jsonc`                  | Worker configuration and bindings                                                                                        |
| `worker-configuration.d.ts`       | Generated binding and runtime types; regenerate with `nx run api-worker:types`                                           |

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

## Monitor entrypoint

`MonitorEntrypoint` is a second, named entrypoint of this Worker for the [uptime monitor](../uptime-worker/README.md), which binds it with `services: [{ binding: "API", service: "sedaia-api", entrypoint: "MonitorEntrypoint" }]`. It has no public route: only the default export is reachable from the internet. It serves `fetch()` rather than RPC methods because the monitor is written in Rust.

| Request           | Answer                                                                                                                                                   |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /database`   | Runs `SELECT 1` through `HYPERDRIVE`: 200 `{ "ok": true, "ms": 12 }`, or 503 with `ok: false`                                                            |
| `GET /recipients` | The addresses of the sudoers and root that aren't disabled, read through `HYPERDRIVE_ADMIN`: 200 `{ "emails": [] }`, or 503 `{ "error": "unavailable" }` |

Each gives up after 5 seconds. Other paths answer 404 and other methods 405, every response is `Cache-Control: no-store`, and errors are only logged.

### Heartbeat

After the hourly cron's cleanup finishes, `src/monitor/heartbeat.ts` sends `POST` to `MONITOR_HEARTBEAT_URL` (in `wrangler.jsonc`, the monitor's public `/heartbeat/api-cron`) with `Authorization: Bearer <HEARTBEAT_SECRET>`. The monitor alerts when none has arrived for 2 hours. It gives up after 5 seconds, and every failure, including a missing secret, is only logged, so the cron never fails because the monitor is down. No heartbeat is sent when the cleanup itself fails, for example when the database can't be reached. A single cleanup step that fails is logged and still counts as a run.

Set the same secret on both Workers before deploying: `npx wrangler secret put HEARTBEAT_SECRET` from this directory and from `services/uptime-worker`. Locally it is in `.env`.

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
| `POST /v2/admin/login/email`        | `{ token }`: confirms a new email address and switches the account to it (no session needed)              |

An invite link is `<WEBAUTHN_ORIGIN>/invite#<token>`, works once and lasts 24 hours. Only the token's hash is stored. If the email fails to send, the account and invite are kept and the response says `emailSent: false`. Every refused token answers the same 401, with the reason only in the audit log.

The `/v2/admin/account` routes email the user a security notice when:

- the password changes (one email, which also says the other sessions were signed out);
- a passkey is added or removed;
- the other sessions are signed out, if there were any;
- a new email address is entered, and again when it is confirmed: both notices go to the old address, if there was one, and neither names an address.

A new address doesn't take over at once. `POST /v2/admin/account/email` (`{ email }`, behind a password confirmation) stores it in `admin.email_changes` and emails it a link, `<WEBAUTHN_ORIGIN>/confirm-email#<token>`, that works once and lasts 24 hours; only the token's hash is stored, and the response says `emailSent`. Opening the link and pressing the button calls `POST /v2/admin/login/email`, which switches the account to the address. Until then the account keeps its old one, so a typo never gets the notices. Asking again replaces the pending address, `DELETE /v2/admin/account/email` drops it, and the cron trigger deletes expired ones.

Accounts without an email address, such as root, get none, and account setup sends none. A notice that fails to send is logged by kind and error code, and never fails the request.

### Avatars

An account can have one profile picture. `admin.users.avatar_key` (migration `016`) holds its R2 key in the asset bucket, always `avatars/<user id>/<name>.<ext>` (`avif`, `png`, `jpg` or `webp`). The database refuses any other shape, and any other account's folder. `GET /v2/admin/account`, `GET /v2/admin/session` and `GET /v2/admin/users` answer it as `avatarUrl`, on `ASSETS_ORIGIN`, or `null`.

Nothing sets it yet. An upload route only has to:

1. check the content type with `isAvatarImageType` and the size against `AVATAR_MAX_BYTES`;
2. put the file at a new `avatarKey(userId, type)` through `ASSETS_BUCKET`;
3. call `setAvatarKey(db, userId, key)` (`null` removes the picture), which answers the key it replaced;
4. delete that old key from the bucket once the update commits.

Each upload gets a new random name, so the CDN never needs a purge. Update the panel's [privacy notice](../../frontends/sedaia-admin/src/pages/public/Privacy.tsx) when uploads ship.

Email goes through [Cloudflare Email Sending](https://developers.cloudflare.com/email-service/), using the `EMAIL` `send_email` binding and the `EMAIL_FROM` var (`accounts@noreply.sedaia-designs.org`) in `wrangler.jsonc`. Every service sends from the `noreply.sedaia-designs.org` subdomain with its own address (the uptime monitor uses `alerts@`), so the apex domain's mail stays with Proton Mail. Before real emails can be sent, `noreply.sedaia-designs.org` must be onboarded in the Email Sending dashboard. `wrangler dev` only simulates sends: it logs each email and saves its text and HTML to local files.

## Audit log

`/v2/admin/audit` lists the entries in `admin.audit_log`, for every signed-in account. Entries never change. Acting on one adds a row to `admin.audit_reviews`. Both tables are append-only for the API's database role: UPDATE and DELETE are revoked.

| Route                                     | What it does                                                                                                                                                                                                                                  |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /v2/admin/audit`                     | Entries, newest first. Filters: `user` and `ip` (sudoers and root only), `action` (a name, or a `prefix.`), `result`, `from`, `to`, `review`. Paged by entry id with `before` and `limit` (1 to 100, default 50)                              |
| `GET /v2/admin/audit/:id`                 | One entry with its review history. 404 for an entry out of the reader's scope                                                                                                                                                                 |
| `POST /v2/admin/audit/:id/reviews`        | `{ status, note? }`, a note of up to 1,000 characters. Sudoers and root set `flagged`, `acknowledged` or `resolved` on any entry. A user sets `reported` on an entry they made, once. 201; 403 and 409 as refused                             |
| `POST /v2/admin/audit/:id/revoke-session` | Signs out the session that made the entry. Sudoers and root, with a passkey step-up; only root may sign out root's session. 204; 409 when the entry has no session, the session has ended or changed token, or it is the caller's own session |

Sudoers and root see every entry, with IP addresses, user agents and reviews. A `user` sees the entries they made, with every outcome, and the successful entries about them. On an entry someone else made, the actor's IP and user agent are hidden. A `user` sees review states and notes only on their own reports, and never another user's `audit.review` entries. Reads aren't audited.

Reporting an entry emails each sudoer and root account that isn't disabled and has an email address, after the response. The email holds the action, its time and a link to the entry, and never the IP address, user agent or details. A failed send is logged and doesn't fail the request.

The worker writes these action names. [`actions.ts`](../../frontends/sedaia-admin/src/lib/audit/actions.ts) gives each a label, and its spec fails when the worker writes a name without one, so a new action needs a label there and a line here.

| Action                           | Label                                   |
| -------------------------------- | --------------------------------------- |
| `account.email.change`           | Changed email                           |
| `account.passkey.add`            | Added a passkey                         |
| `account.passkey.options`        | Started adding a passkey                |
| `account.passkey.remove`         | Removed a passkey                       |
| `account.passkey.rename`         | Renamed a passkey                       |
| `account.password.change`        | Changed password                        |
| `account.profile.update`         | Updated profile                         |
| `account.session.revoke`         | Signed out a session                    |
| `account.session.revoke_others`  | Signed out other sessions               |
| `api_key.create`                 | Created a CI key                        |
| `api_key.denied`                 | CI key refused                          |
| `api_key.revoke`                 | Revoked a CI key                        |
| `audit.review`                   | Reviewed an audit entry                 |
| `audit.revoke_session`           | Signed out a session from the audit log |
| `auth.elevate`                   | Confirmed with a passkey                |
| `auth.elevate.options`           | Started passkey confirmation            |
| `auth.enroll`                    | Enrolled a passkey                      |
| `auth.enroll.options`            | Started passkey enrollment              |
| `auth.invite`                    | Accepted an invite                      |
| `auth.login`                     | Signed in                               |
| `auth.passkey`                   | Signed in with a passkey                |
| `auth.passkey.options`           | Started passkey sign-in                 |
| `auth.password.reset`            | Reset password                          |
| `auth.verify`                    | Confirmed password                      |
| `catalog.cache.purge`            | Purged the catalog cache                |
| `release.create`                 | Created a release                       |
| `release.delete`                 | Deleted a release                       |
| `release.publish`                | Published a release                     |
| `release.purge`                  | Permanently removed a release or build  |
| `release.restore`                | Restored a release                      |
| `release.schedule`               | Scheduled a release                     |
| `release.unschedule`             | Unscheduled a release                   |
| `release.update`                 | Updated a release                       |
| `release_build.create`           | Added a build                           |
| `release_build.delete`           | Deleted a build                         |
| `release_build.publish`          | Published a build                       |
| `release_build.restore`          | Restored a build                        |
| `release_build.update`           | Updated a build                         |
| `release_build.upload`           | Uploaded a build file                   |
| `release_label.set`              | Set a release label                     |
| `release_listing.create`         | Added a marketplace listing             |
| `release_listing.delete`         | Deleted a marketplace listing           |
| `release_listing.sync`           | Synced a marketplace listing            |
| `release_listing.update`         | Updated a marketplace listing           |
| `release_project.create`         | Created a project                       |
| `release_project.manager_add`    | Added a project manager                 |
| `release_project.manager_remove` | Removed a project manager               |
| `release_project.update`         | Updated a project                       |
| `render.create`                  | Created a render                        |
| `render.delete`                  | Deleted a render                        |
| `render.image`                   | Uploaded a render image                 |
| `render.publish`                 | Published a render                      |
| `render.purge`                   | Permanently removed a render            |
| `render.reschedule`              | Rescheduled a render                    |
| `render.restore`                 | Restored a render                       |
| `render.unschedule`              | Unscheduled a render                    |
| `render.update`                  | Updated a render                        |
| `session.keepalive`              | Kept the session alive                  |
| `storage.analytics`              | Viewed storage analytics                |
| `storage.delete`                 | Deleted a file                          |
| `storage.grant`                  | Granted storage access                  |
| `storage.list`                   | Listed files                            |
| `storage.list_grants`            | Listed storage access                   |
| `storage.move`                   | Moved a file                            |
| `storage.overwrite`              | Replaced a file                         |
| `storage.revoke`                 | Removed storage access                  |
| `storage.upload`                 | Uploaded a file                         |
| `storage.usage`                  | Viewed storage usage                    |
| `storage.view`                   | Viewed a file                           |
| `users.disable`                  | Disabled an account                     |
| `users.enable`                   | Enabled an account                      |
| `users.invite`                   | Invited a user                          |
| `users.invite.email`             | Sent an invite email                    |
| `users.invite.resend`            | Resent an invite                        |
| `users.invite.revoke`            | Revoked an invite                       |

## Analytics

Figures come from Cloudflare wherever it already has them. The hourly cron rolls them up into daily tables in Postgres (`admin.analytics_*_daily`, migration `016`), so they outlive Cloudflare's retention, and the admin routes only ever read those tables.

| Figure       | Source                                                                                                   | Table                                            |
| ------------ | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Events       | Workers Analytics Engine dataset `sedaia_events`, written by `POST /v2/analytics/events` (kept 3 months) | `analytics_events_daily`                         |
| Page traffic | The zones' HTTP analytics (`httpRequestsAdaptiveGroups`): visitors' successful HTML GETs (kept ≥31 days) | `analytics_hosts_daily`, `analytics_pages_daily` |
| Storage      | R2's storage analytics (`r2StorageAdaptiveGroups`): each bucket's last reading of the day                | `analytics_storage_daily`                        |

Page traffic counts only hosts that Cloudflare proxies. The sites will move from Vercel to Cloudflare, and their figures will start then.

### Sending events

The sites send events through [`@sedaia/analytics`](../../packages/analytics/README.md). `POST /v2/analytics/events` takes a JSON batch of up to 20 events (16 KiB), sent as `text/plain` so that no preflight is needed, from an origin in `src/v2/analytics/sites.ts`. It answers 204, 400 (and stores nothing) when any event breaks the protocol, 403 for another origin, 413 for a body that is too big, and 429 past `ANALYTICS_RATE_LIMIT` (60 batches a minute per IP). The site comes from `Origin`, never from the body, and production, preview (`dev.*`) and local dev events are marked apart. Only production events are rolled up. Each event becomes one data point, laid out as `EVENT_COLUMNS` in `src/v2/analytics/dataset.ts`: never reorder those columns. No IP address, user agent or cookie is stored. The IP is used only as the rate limit's key.

To add a site, add it to `ANALYTICS_SITES`. Its production hosts are then rolled up too, once their zone is in `ANALYTICS_ZONE_IDS`.

### Rollup

`rollUpAnalytics` (`src/v2/analytics/rollup.ts`) runs last in the hourly cron. Each source starts again at the last day it rolled up, covering at least yesterday and today, and replaces those days. On its first run it backfills as far as Cloudflare keeps data: 90 days of events, 30 of storage, and 30 of page traffic at a week per run, since that source is queried a day at a time. Each source runs on its own, so one that fails is logged and the others still run. Storage readings are upserted rather than replaced, since R2's figures can arrive late.

It needs:

- `CF_ANALYTICS_TOKEN` (`wrangler secret put`): a token with **Account → Account Analytics → Read** and **Zone → Analytics → Read** on the zones;
- `R2_ACCOUNT_ID`, the account's ID, which presigned uploads already use;
- `ANALYTICS_ZONE_IDS` in `wrangler.jsonc`: comma-separated zone IDs, up to 10. Left empty, page traffic is skipped.

Without the token or the account, nothing is rolled up. That is the normal state in local dev, whose events never reach the production dataset either.

On the first production run, check the logs for `analytics rollup failed`. A few `httpRequestsAdaptiveGroups` filter fields (`edgeResponseContentTypeName`, `edgeResponseStatus_lt`, `clientRequestHTTPMethodName`) and the SQL API's `FORMAT JSON` output come from the API's schema rather than an example in Cloudflare's docs. If Cloudflare refuses one, `PAGES_QUERY` and `eventsSql` in `src/v2/analytics/sources.ts` are the only places to change.

### Reading

`/v2/admin/analytics` is for every signed-in account. Each route takes `from` and `to` (UTC `YYYY-MM-DD`, both included). The range defaults to the last 30 days and can cover at most 366. Every response says when its newest row was rolled up (`updatedAt`). The types are in `@sedaia/types/api/v2/responses`.

| Route                             | What it answers                                                                                                     |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `GET /v2/admin/analytics/sites`   | The sites events come from, with their production hosts                                                             |
| `GET /v2/admin/analytics/events`  | Per-day totals for every day of the range, and the 200 largest site, name and label totals. Filters: `site`, `name` |
| `GET /v2/admin/analytics/pages`   | Per-day views and visits, and the 50 most-viewed paths. Filters: `site` (its production hosts) or `host`            |
| `GET /v2/admin/analytics/storage` | Each bucket's size per day, and its latest reading. Filter: `bucket`                                                |

## Writing a route

Register routes with `openapi()` on a router from `createRouter()` so they are validated and documented, and mount that router from `src/v1/index.ts`. `src/v1/routes/creations.ts` is the shortest complete example. The pattern:

- Define the route with `createRoute({ method, path, operationId, tags, summary, request, responses })`, using `jsonResponse`, `errorResponse`, `textResponse` and `redirectResponse` from `src/lib/responses.ts`. Operation IDs are stable kebab-case; the docs app uses them as page URLs.
- Read data through a catalog source on `c.var.catalogs`, or through `useDatabase(c)` with parameterized queries, so tests can run without a database.
- Throw `InvalidRequestException` or `ResourceNotFoundException` for 400s and 404s; the error handler writes the `ErrorResponse`.
- Add `publicCacheHeaders()` (as router or route middleware) to cacheable responses.
- Register a static segment such as `/{branch}/latest` before a parameter in the same position (`/{branch}/{major}`); Hono matches routes in registration order.

A public or CI route under `/v2` is a plain Hono route with its own validation, so it isn't registered with `openapi()`. Describe it in `src/v2/openapi/document.ts` instead, with `describe({ ... })` and the same `createRoute()` fields, and add or extend its response schema in `src/v2/openapi/schemas.ts`. Each schema `satisfies` the route's response type, so the typecheck fails when the two drift apart. Operation IDs start with `v2-`. `src/openapi.test.ts` fails when a public or CI route is served but not described, or described but not served. `/v2/admin` and `/v2/analytics` stay out of the document.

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
npx nx run api-worker:openapi     # regenerate openapi.json and openapi-v2.json after changing a route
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

CI deploys the Worker when its `package.json` version is bumped, holding it back while a migration is pending; see `docs/releasing.md`.
