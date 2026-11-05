# Sedaia business (SvelteKit)

SvelteKit 3 and Svelte 5 rewrite of the Sedaia Designs business site, replacing the SolidJS app in `apps/business`. Run commands from the repository root:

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
- Business pages live in the `src/routes/(site)` group, whose layout adds the navbar and footer. The root `+error.svelte` adds them itself.
- The portfolio lives at `src/routes/portfolio`, outside that group, with its own look. The personal domain serves it as its home page: the root `vercel.json` rewrites `/` on that host to `/portfolio`, and the `reroute` hook in `src/hooks.ts` (see `src/lib/portfolio-host.ts`) maps the same URL for the client router. On the dev hosts, `vercel.json` also redirects `/portfolio` to the personal domain's home page. To preview it locally, open http://portfolio.localhost:3002.
- Product pages are generated from JSON files in `src/lib/content/products/<category>/<slug>.json` and served at `/products/<category>/<slug>`.
- Images load straight from `https://assets.sedaia-designs.org`. Content and component props hold root-relative CDN paths such as `/images/headers/about-preview.avif`, and markup turns them into URLs with `cdnUrl` from `src/lib/cdn.ts`. Never reference them as same-origin paths: the root `vercel.json` only redirects those, which costs every image an extra round trip.
- Typed API handlers live in `src/lib/api`. Download links use the API redirect routes, never CDN URLs built from bucket paths.
- Vercel Web Analytics is injected in production builds only.
- The Content Security Policy is set by `kit.csp` in `vite.config.ts`: a `<meta>` tag with script hashes on prerendered pages, and a header with nonces on server-rendered ones. Loading from a new origin (a script, image host, or API) requires adding it there. The other security headers (`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`) are set on the `business-svelte` service in the root `vercel.json`.

## Tests

`test` runs two Vitest projects:

- `server`: `*.spec.ts` unit tests run in Node.
- `client`: `*.svelte.spec.ts` component tests run in headless Chromium through Playwright.

## Creations vs Products

Creations are finished projects, such as websites, renders, and art. Products are assets, plugins, and apps that are maintained and updated regularly, such as SACR and Blender Development builds.
