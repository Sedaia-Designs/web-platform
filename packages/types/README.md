# Types

Shared TypeScript types for the Sedaia apps and packages. The package is types-only: it ships no runtime code and is imported from source, so it needs no build step.

Types are grouped into categories by where they live, and each category is its own entry point. There is no root export, so every import names its category, and two categories can each have a type with the same name.

| Import path                       | Contents                                         |
| --------------------------------- | ------------------------------------------------ |
| `@sedaia/types/database`          | Postgres rows, inserts and enums                 |
| `@sedaia/types/api/v1/responses`  | Response bodies of the v1 API                    |
| `@sedaia/types/api/v2/responses`  | Response bodies of the v2 API                    |

Each API version has its own category, so a type from one version is never reused by another, even when the shapes match. The v1 types mirror the API worker's zod schemas; `apps/api-worker/src/v1/schemas.test.ts` fails the typecheck when they drift apart.

```ts
import type { AccountRole } from '@sedaia/types/database';
import type { SessionResponse } from '@sedaia/types/api/v2/responses';
```

Import with `import type` so nothing from this package ends up in a bundle.

To add a type, put it in its category's folder under `src/` and re-export it with `export type` from that folder's `index.ts`. To add a category, create the folder with an `index.ts` and add a matching entry to `exports` in `package.json`.

To use the package in an app or package, add `"@sedaia/types": "workspace:*"` to its dependencies and run `pnpm install`.
