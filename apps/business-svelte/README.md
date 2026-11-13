# Sedaia business (SvelteKit)

The Sedaia Designs business site, built with SvelteKit 3 and Svelte 5. Run commands from the repository root:

```sh
npx nx run @sedaia/business-svelte:dev
npx nx run @sedaia/business-svelte:build
npx nx run @sedaia/business-svelte:test
npx nx run @sedaia/business-svelte:typecheck
npx nx run @sedaia/business-svelte:eslint:lint
```

The development server uses http://localhost:3002. It proxies `/v1/` to the local API on port 8080; `vite preview` reuses the same proxy. The preview server reads the build manifest at startup, so restart it after rebuilding.

## How it is built

- Every page is prerendered (`src/routes/+layout.ts`). Data from the API, such as release catalogs and renders, is fetched in the browser after mount.
- `@sveltejs/adapter-vercel` serves the prerendered pages statically. Other requests reach the server function, where `src/hooks.server.ts` redirects the old SolidJS page URLs (see `src/lib/legacy-redirects.ts`) and `src/routes/+error.svelte` renders unknown routes as a 404.
- Pages live directly under `src/routes`. The root `+layout.svelte` adds the navbar and footer around every page, including `+error.svelte`.
- The portfolio is its own app, `apps/portfolio-svelte`, on the personal domain. `/portfolio` here redirects to it (see `src/lib/legacy-redirects.ts`).
- Product pages are generated from JSON files in `src/lib/content/products/<category>/<slug>.json` and served at `/products/<category>/<slug>`.
- Images load straight from `https://assets.sedaia-designs.org`. Content and component props hold root-relative CDN paths such as `/images/headers/about-preview.avif`, and markup turns them into URLs with `cdnUrl` from `@sedaia/ui`. Never reference them as same-origin paths: `vercel.json` only redirects those, which costs every image an extra round trip.
- Every page renders `PageMeta` from `@sedaia/ui/svelte` for its title, description, canonical URL on `https://www.sedaia-designs.org`, and Open Graph and Twitter card tags, built with `@sedaia/seoHelpers`. Link previews don't show AVIF, so pages without a JPEG, PNG, or WebP image share `DEFAULT_SHARE_IMAGE` from the package's `sites.ts`.
- The navbar, `Anchor`, global styles and fonts, `RenderModal`, and the CDN and renders helpers come from `packages/ui`, which `apps/portfolio-svelte` and the admin panel share: components from `@sedaia/ui/svelte`, helpers from `@sedaia/ui`, and styles from `@sedaia/ui/styles/app.scss`. Links to the portfolio use `siteOrigins.portfolio`, which `vite.config.ts` points at the production, dev, or local portfolio from `VERCEL_ENV`.
- `/sitemap.xml` (`src/routes/sitemap.xml/+server.ts`) is prerendered from the route files, so new static pages are listed automatically. A new dynamic route fails the build until its paths are added to `dynamicRoutes` there.
- Typed API handlers live in `src/lib/api`. Download links use the API redirect routes, never CDN URLs built from bucket paths.
- Vercel Web Analytics is injected in production builds only.
- The Content Security Policy is set by `kit.csp` in `vite.config.ts`: a `<meta>` tag with script hashes on prerendered pages, and a header with nonces on server-rendered ones. Loading from a new origin (a script, image host, or API) requires adding it there. The other security headers (`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`) are set in `vercel.json`, along with `X-Robots-Tag: noindex` on `dev.sedaia-designs.org`. It also sends `/v1` to the dev API on that host and to the production API elsewhere; `src/lib/vercel-config.spec.ts` checks these rules.

## Tests

`test` runs two Vitest projects:

- `server`: `*.spec.ts` unit tests run in Node.
- `client`: `*.svelte.spec.ts` component tests run in headless Chromium through Playwright.

## Creations vs Products

Creations are finished projects, such as websites, renders, and art. Products are assets, plugins, and apps that are maintained and updated regularly, such as SACR and Blender Development builds.
