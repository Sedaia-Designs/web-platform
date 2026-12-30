# @sedaia/api

Universal helpers for calling the Sedaia API (`services/api-worker`) from any app, plus async request state for Svelte 5 and SolidJS 2.

Only code that every app can share lives here. Each app keeps its own handlers (routes, response types, normalization) and builds them on these helpers, e.g. `frontends/business-svelte/src/lib/api/products.ts` and `frontends/sedaia-admin/src/api/admin.ts`.

The package ships source and has no build step. Vite resolves the framework entry points through the `svelte` or `solid` export condition. SvelteKit apps must list `@sedaia/api` in `ssr.noExternal`.

## Usage

```json
"dependencies": { "@sedaia/api": "workspace:*" }
```

### Core (`@sedaia/api`)

Framework-agnostic and safe on the server.

| Export                              | Purpose                                                                                       |
| ----------------------------------- | --------------------------------------------------------------------------------------------- |
| `createRoutes(base)`                | Route builder: `route()` returns `base`, `route('/x')` returns `base/x`                       |
| `joinPath(base, ...segments)`       | Joins URI-encoded path segments under a base path                                             |
| `request(url, context, init?)`      | `fetch` that throws an `ApiError` on a non-2xx response                                       |
| `fetchJson<T>(url, context, init?)` | `request` followed by a JSON body (the type is trusted, not validated)                        |
| `fetchMessage(url, context, init?)` | `request` followed by an `ApiMessage`, from a JSON or plain-text body                         |
| `readMessage(res)`                  | Reads `{ message }` JSON, or wraps a `text/plain` body (such as the `/v2/admin` placeholders) |
| `ApiError`                          | Carries `status`; its message reads `<context>: <status>`                                     |
| `errorMessage(error)`               | A displayable string for any rejection                                                        |

```ts
import { createRoutes, fetchMessage } from '@sedaia/api';

const api = createRoutes('/v2/admin');
export const fetchAdminStatus = () =>
    fetchMessage(api('/auth'), 'Could not reach the admin API', {
        cache: 'no-store',
    });
```

### Svelte (`@sedaia/api/svelte`)

- `createRequest(fn)` returns `{ data, error, pending, run(...args) }` for on-demand actions. Each run clears the previous result.
- `createResource(fetcher, { refreshInterval? })` returns `{ data, error, loading, refresh() }`. It loads when the component mounts, so it never runs while prerendering, and it keeps the last data when a refresh fails. It reloads when reactive state the fetcher reads synchronously changes. Call it during component initialization.

```svelte
<script lang="ts">
    import { createResource } from '@sedaia/api/svelte';
    import { getDownloadCatalog } from '#lib/api/products.ts';

    let { source } = $props();
    const catalog = createResource(() => getDownloadCatalog(source), {
        refreshInterval: 360_000,
    });
</script>
```

### SolidJS (`@sedaia/api/solid`)

- `createRequest(fn)` returns `data`, `error` and `pending` accessors plus `run(...args)`.

For data a component reads, use Solid 2's async `createMemo` under a `<Loading>` boundary instead of a helper.

```tsx
import { createRequest } from '@sedaia/api/solid';

const auth = createRequest(fetchAdminStatus);
<button onClick={() => void auth.run()} disabled={auth.pending()}>
    Sign in
</button>;
```

With both helpers, only the latest run or load updates the state, so a slow, superseded response never overwrites a newer one.

## Checks

```sh
npx nx run @sedaia/api:typecheck   # tsc (core + Solid) and svelte-check (Svelte)
npx nx run @sedaia/api:test
```
