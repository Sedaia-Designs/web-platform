---
name: add-api-route
description: Add a v1 route to the Cloudflare Workers API (services/api-worker) and its typed Business or Portfolio frontend handler. Use when creating an endpoint that a frontend app will fetch.
---

# Add an API route

## Before you start

- Follow the repository's AGENTS.md instructions. Load the `nx-workspace` skill before exploring projects and use `nx-run-tasks` when running project checks (without those skills, query projects with `npx nx show` and run checks through `npx nx`).
- This skill covers `/v1` only. `/v2` (`services/api-worker/src/v2/`) holds the admin app's routes, which are not in any public OpenAPI document; follow the existing `/v2/admin` routes and their guards in `src/v2/admin/lib/` instead. A public or CI `/v2` route is described in `src/v2/openapi/document.ts` rather than with `openapi()`; see "Writing a route" in `services/api-worker/README.md`.
- Read `services/api-worker/README.md` ("Writing a route") and the neighbouring files in `services/api-worker/src/v1/routes/`. Choose the router that fits the resource and check where `src/v1/index.ts` mounts it. Do not infer the URL from a file name.
- Identify the response shape from the catalog source or query that produces it. Check nullability, arrays and field names against the JSON actually returned.

## Worker route

- Define response bodies as Zod schemas in `src/v1/schemas.ts` with `.openapi('Name')`, and describe fields with `.openapi({ description, example })`. Parse database rows through the schema so the response matches the documented shape.
- Register the route with `.openapi(createRoute({ ... }), handler)` on a router from `createRouter()`, as in `src/v1/routes/creations.ts`:
    - `operationId`: stable kebab-case. It becomes the docs page URL (`/api/operations/<id>/`) and generated client names, so never rename an existing one.
    - `tags`: one value from `ApiTags` in `src/lib/openapi.ts`. Each tag is a sidebar group in the docs.
    - `summary` (and `description` when needed), then `request` (`params`, `query`) as Zod objects.
    - `responses`: one entry per status, built with `jsonResponse`, `errorResponse`, `textResponse` or `redirectResponse` from `src/lib/responses.ts`.
- Read data through a catalog source on `c.var.catalogs`, or through `useDatabase(c)` with parameterized queries. Add a method to the source interface in `src/v1/catalogs/types.ts` rather than querying from the handler, so tests can use fake catalogs.
- Throw `InvalidRequestException` or `ResourceNotFoundException` from `src/lib/errors.ts` for 400s and 404s; the error handler writes the `ErrorResponse` body. Never return plain-text errors.
- Add `publicCacheHeaders()` to cacheable responses (routers under `/v1/products` and `/v1/creations` already apply it).
- Register a static segment (`/{branch}/latest`) before a parameter in the same position (`/{branch}/{major}`); Hono matches in registration order.

## Tests and OpenAPI snapshot

- Add focused tests to `src/v1/routes.test.ts` using the fixtures in `src/test/fixtures.ts`: method, path, status, representative body, and each error case. Add the new operation ID to the operation ID test.
- Run `npx nx run api-worker:openapi` to regenerate `services/api-worker/openapi.json`, review its diff, and commit it with the route. `src/openapi.test.ts` fails when the snapshot is out of date, and the docs app renders its API reference from this file.

## Business or Portfolio frontend

- Create or update an API handler next to the other API utilities. Put handlers shared by more than one frontend in `packages/ui/src/api/` (framework-neutral, exported from `@sedaia/ui`), and handlers used by one app in that app's `src/lib/`. Use `packages/ui/src/api/renders.ts` as an example of the pattern, not as the source of every endpoint's path or shape.
- Fetch the exact same-origin path the Worker mounts (for example `/v1/creations/renders`), throw an error with a descriptive message when the response is not OK, and set request options such as a cache policy only when the request needs them.
- Export a TypeScript `interface` for each response object shape. Use an array or wrapper type when the endpoint returns a collection. Match the API's JSON field names and nullable fields; the cast to the response type is compile-time only and does not validate the response at runtime.
- Add a spec next to the handler, like `renders.spec.ts`. Give the handler a descriptive function name and a `Promise<ResponseType>` return type. Update existing callers when replacing a handler.

## Verify

- Run `npx nx run-many -p api-worker <frontend project> -t typecheck test eslint:lint`. Check that the frontend URL matches the full Worker route and that the response type matches the returned JSON.
- To try it against real data, run `npx nx run api-worker:dev` (port 8080, which the frontend dev proxies use) with `services/api-worker/.env` set up as the README describes.
- Review the diff and run `git diff --check`. Preserve unrelated working-tree changes.
