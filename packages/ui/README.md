# Sedaia UI

UI helpers, global styles, fonts, and components shared by every Sedaia frontend: the business site (`frontends/business-svelte`) and Sakura's portfolio (`frontends/portfolio-svelte`), both SvelteKit, and the admin panel (`frontends/sedaia-admin`, SolidJS 2). Code used by only one app stays in that app.

The package is imported from source, like `@sedaia/icons` and `@sedaia/api`; the apps compile it, so it has no build step. Each framework has its own entry point, so an app never loads the other framework's components.

| Entry point           | Contents                                                                                                                                                         | Used by        |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| `@sedaia/ui`          | Framework-neutral helpers: `cdnUrl`, the renders API, the shared links, the site origins in `sites.ts`, `isExternalHref` and `anchorTargetRel`, and `sedaiaLogo` | All apps       |
| `@sedaia/ui/svelte`   | Svelte 5 components: the navbar, `Anchor`, `RenderModal`, `PageMeta`. The navbar and `PageMeta` read `$app/state`, so they need SvelteKit                        | SvelteKit apps |
| `@sedaia/ui/solid`    | SolidJS 2 components: `Anchor`                                                                                                                                   | Admin panel    |
| `@sedaia/ui/styles/*` | The global stylesheet `app.scss` and its partials: `_tailwind.scss` (design tokens), `_fonts.scss` (brand fonts), `_mixins.scss`                                 | All apps       |
| `@sedaia/ui/config`   | Plain values for the apps' `vite.config.ts` (`CDN_ORIGIN`)                                                                                                       | All apps       |

## Adding a component

Put framework-neutral logic (types, URL helpers, API handlers, defaults) in `src/` and import it from the component, so the Svelte and Solid versions behave the same. `Anchor` is the example: both components take their defaults from `src/href.ts`. Svelte components go in `src/svelte/components/` and are exported from `src/svelte/index.ts`; Solid components go in `src/solid/` and are exported from `src/solid/index.ts`. A component only needs a version for the frameworks that use it.

## Styles

The SvelteKit apps import `@sedaia/ui/styles/app.scss` once in `src/routes/+layout.svelte`, and add `src/styles` to their SCSS load paths in `vite.config.ts` so components can `@use 'mixins'`.

The admin panel keeps its own global stylesheet and loads the partials by package path, such as `@use '@sedaia/ui/styles/tailwind'` and `@use '@sedaia/ui/styles/mixins'`. Vite resolves these through the package's `exports` and editors through `node_modules`, so they need no load path. Prefer this form in new stylesheets.

## Site origins

Links between the two sites go to the other site in the same deployment: production or local. Each app's `vite.config.ts` defines `__SEDAIA_DEPLOYMENT__` as `production` for `vite build` and `local` otherwise, and its `wrangler.jsonc` defines it as `production` for the Worker. Canonical URLs always use the production origins.

## Fonts

The brand fonts and their OFL licenses are in `src/assets/fonts/google/`. `src/styles/_fonts.scss` references them with relative URLs, so each app's build bundles them with hashed names.

## Tests

`npx nx run @sedaia/ui:test` runs three Vitest projects: framework-neutral `*.spec.ts` in Node, `src/svelte/**/*.svelte.spec.ts` in headless Chromium, and `src/solid/**/*.spec.tsx` in jsdom. Without a SvelteKit app, `$app/state` resolves to `src/svelte/test/app-state.svelte.ts`.

`npx nx run @sedaia/ui:typecheck` checks the neutral and Svelte code with `svelte-check` and the Solid code with `tsc -p tsconfig.solid.json`.
