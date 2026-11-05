# @sedaia/icons

Sedaia's SVG icon set, with an `IconBundle` component for Svelte 5 and for SolidJS 2. Ported from the `IconBundle` in `@sedaia/ui`.

The package ships source and has no build step. Each app compiles the component it imports, which Vite resolves through the `svelte` or `solid` export condition.

## Usage

Add the dependency to the app's `package.json`:

```json
"dependencies": { "@sedaia/icons": "workspace:*" }
```

Svelte:

```svelte
<script lang="ts">
    import { IconBundle } from '@sedaia/icons/svelte';
</script>

<IconBundle name="github" />
<IconBundle name="envelope" label="Email" class="contact-icon" />
```

SolidJS:

```tsx
import { IconBundle } from '@sedaia/icons/solid';

<IconBundle name="github" class="your-icon-class" />;
```

Both components accept any SVG attributes. Icons are decorative (`aria-hidden`) unless you pass `label`, which gives them `role="img"` and an accessible name. They draw in `currentColor`.

- **Svelte** renders `<span class="icon"><svg>…</svg></span>`. The wrapper defaults to `1.25em` square; resize it from a parent with `:global(.icon)`.
- **Solid** renders `<div class="icon"><svg>…</svg></div>`, the same markup as `@sedaia/ui`, so existing `.icon` styles keep working.

The framework-agnostic registry (`IconName`, `iconNames`, `getIconMarkup`) is exported from the package root and from both entry points.

## Adding icons

Use the `add-project-icon` skill. In short: put a normalized 24×24 SVG in `src/assets/` and register it in `src/registry.ts`.

## Checks

```sh
npx nx run @sedaia/icons:typecheck   # tsc (registry + Solid) and svelte-check (Svelte)
npx nx run @sedaia/icons:test        # every registered name resolves to its SVG
```
