# Types

Shared TypeScript types for the Sedaia apps and packages. The package is types-only: it ships no runtime code and is imported from source, so it needs no build step.

Add types under `src/` and re-export them from `src/index.ts` with `export type`. Import them with `import type` so nothing from this package ends up in a bundle.

```ts
import type { Example } from '@sedaia/types';
```

To use it in an app or package, add `"@sedaia/types": "workspace:*"` to its dependencies, run `pnpm install`, and import from `@sedaia/types`.
