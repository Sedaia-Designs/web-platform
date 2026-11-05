# Sedaia UI (Svelte)

Svelte components, global styles, fonts, and helpers shared by the two Sedaia SvelteKit sites: the business site (`apps/business-svelte`) and Sakura's portfolio (`apps/portfolio-svelte`). Code used by only one site stays in that app.

The package is imported from source, like `@sedaia/icons`; the apps compile it, so it has no build step.

- `@sedaia/ui-svelte`: the navbar, `Anchor`, `RenderModal`, `PageMeta`, the CDN and renders API helpers, the shared links, and the site origins in `sites.ts`.
- `@sedaia/ui-svelte/styles/app.scss`: the global stylesheet, with the design tokens, mixins, and brand fonts. Each app imports it once in `src/routes/+layout.svelte` and adds `src/lib/styles` to its SCSS load paths so its components can `@use 'mixins'`.
- `@sedaia/ui-svelte/config`: plain values for the apps' `vite.config.ts` (`CDN_ORIGIN`, `deploymentFor`).

## Site origins

Links between the two sites go to the other site in the same deployment: production, dev (Vercel preview deployments such as the `dev` branch), or local. Each app's `vite.config.ts` defines `__SEDAIA_DEPLOYMENT__` from `deploymentFor(process.env.VERCEL_ENV)`. Canonical URLs always use the production origins.

## Fonts

The brand fonts and their OFL licenses are in `src/lib/assets/fonts/google/`. `src/lib/styles/_fonts.scss` references them with relative URLs, so each app's build bundles them with hashed names under `_app/immutable/`.

## Tests

`npx nx run @sedaia/ui-svelte:test` runs `*.spec.ts` in Node and `*.svelte.spec.ts` in headless Chromium. Without a SvelteKit app, `$app/state` resolves to `src/test/app-state.svelte.ts`.
