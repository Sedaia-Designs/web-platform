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
- **Solid** renders the same `<span class="icon"><svg>…</svg></span>` markup, unstyled; size it from the app's own `.icon` styles.

The framework-agnostic registry (`IconName`, `iconNames`, `getIconMarkup`) is exported from the package root and from both entry points.

## Adding icons

Use the `add-project-icon` skill. In short: put a normalized 24×24 SVG in the right category folder and register it in `src/registry.ts` as `<category>/<file>`.

- `src/assets/logos/`: platform and social brand logos (GitHub, Discord, YouTube, …).
- `src/assets/software/`: software and tool logos (Blender, Python, Git, …).
- `src/assets/ui/`: interface glyphs (arrows, menus, envelope, passkey, …).
- `src/assets/features/`: icons for Sedaia products and tool features (image management, rig renaming, …).

Add a new category folder when an icon fits none of these.

## Checks

```sh
npx nx run @sedaia/icons:typecheck   # tsc (registry + Solid) and svelte-check (Svelte)
npx nx run @sedaia/icons:test        # every registered name resolves to its SVG
```
