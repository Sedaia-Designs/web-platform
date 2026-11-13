# Sakura Sedaia portfolio (SvelteKit)

Sakura Sedaia's portfolio on the personal domain, built with SvelteKit 3 and Svelte 5. Run commands from the repository root:

```sh
npx nx run @sedaia/portfolio-svelte:dev
npx nx run @sedaia/portfolio-svelte:build
npx nx run @sedaia/portfolio-svelte:test
npx nx run @sedaia/portfolio-svelte:typecheck
npx nx run @sedaia/portfolio-svelte:eslint:lint
```

The development server uses http://localhost:3003. It proxies `/v1/` to the local API on port 8080, and its navbar links to the business site at http://localhost:3002.

## How it is built

- The portfolio (`src/routes/+page.svelte`) is the site's only page. It is prerendered, along with `/sitemap.xml` and `/robots.txt`; the latest renders are fetched from the API in the browser after mount.
- `@sveltejs/adapter-vercel` serves the prerendered files statically. Every other URL reaches the server function, where `src/hooks.server.ts` redirects it to the same path on the business site (see `src/lib/business-redirect.ts`).
- The navbar, `Anchor`, global styles and fonts, `RenderModal`, `PageMeta`, and the CDN and renders helpers come from `packages/ui`, shared with `apps/business-svelte` and the admin panel: components from `@sedaia/ui/svelte`, helpers from `@sedaia/ui`, and styles from `@sedaia/ui/styles/app.scss`. Links to the business site use `siteOrigins.business`, which `vite.config.ts` points at the production, dev, or local business site from `VERCEL_ENV`. The canonical URL is always `https://www.sakura-sedaia.com/`.
- Images load from `https://assets.sedaia-designs.org` through `cdnUrl`; never reference them as same-origin paths.
- Vercel Web Analytics is injected in production builds only.
- The Content Security Policy is set by `kit.csp` in `vite.config.ts`, as in the business app. Loading from a new origin requires adding it there.
- `vercel.json` configures the app's Vercel project: the other security headers, `X-Robots-Tag: noindex` on `dev.sakura-sedaia.com`, and `/v1` rewrites to the dev API on that host and the production API elsewhere. `src/lib/vercel-config.spec.ts` checks these rules.

## Tests

`test` runs two Vitest projects:

- `server`: `*.spec.ts` unit tests run in Node.
- `client`: `*.svelte.spec.ts` component tests run in headless Chromium through Playwright.
