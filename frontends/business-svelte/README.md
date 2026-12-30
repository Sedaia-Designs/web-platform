# Sedaia business (SvelteKit)

The Sedaia Designs business site, built with SvelteKit 3 and Svelte 5. Run commands from the repository root:

```sh
npx nx run @sedaia/business-svelte:dev
npx nx run @sedaia/business-svelte:build
npx nx run @sedaia/business-svelte:test
npx nx run @sedaia/business-svelte:typecheck
npx nx run @sedaia/business-svelte:eslint:lint
npx nx run @sedaia/business-svelte:deploy
```

The development server uses http://localhost:3002. It proxies the API routes the Worker passes through (`/v1/`, `/v2/creations/`, `/v2/products/` and `/v2/analytics/events`) to the local API on port 8080 (`npx nx run api-worker:dev`); `vite preview` reuses the same proxy. The preview server reads the build manifest at startup, so restart it after rebuilding.

To try the built site in its Worker, run the local API, build, then `npx wrangler dev` in this directory. The `API` binding connects to the local `sedaia-api`.

## Hosting

The site is the `sedaia-business` Cloudflare Worker (`wrangler.jsonc`), with static assets, on the custom domains `www.sedaia-designs.org` and `sedaia-designs.org`. CI deploys it when its `package.json` version is bumped (`docs/releasing.md`). `deploy` builds, tests, typechecks and lints, then runs `wrangler deploy`; ask before deploying by hand, because it changes the live site. There is no dev host and there are no preview URLs.

The Worker (`worker/index.ts`, tested in `worker/index.spec.ts`) runs before the static files for every request, because Cloudflare applies neither `_headers` nor `_redirects` to a Worker's responses. It:

- redirects the apex to `https://www.sedaia-designs.org` (308);
- passes `/v1/*`, `/v2/creations/*`, `/v2/products/*` and `POST /v2/analytics/events` to `sedaia-api` over a service binding, so `/v2/admin` and `/v2/ci` stay off this origin. What the API marks cacheable with `CDN-Cache-Control` is kept in Cloudflare's cache for that long with the API's `Cache-Tag`, so the admin panel's purges reach it;
- redirects the old same-origin `/images/*` and `/downloads/*` (307) and `/creations/<year>/*` (308) to the asset CDN, and the old site's moved pages (`src/lib/legacy-redirects.ts`);
- serves `build/`, answering a path without a page with `404.html` and a 404 status;
- moves each page's CSP from its `<meta>` tag into a `Content-Security-Policy` header, adding `frame-ancestors 'none'` and a fresh `script-src` nonce. Cloudflare puts that nonce on the inline script the zone's Bot Fight Mode injects, which it reads only from a header. Pages are always fetched whole and sent without `ETag`, so a 304 never pairs an old page with a new nonce;
- sends `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy` and `Permissions-Policy` on every response (and `Content-Security-Policy: frame-ancestors 'none'` on what isn't a page or from the API), and a year's `immutable` caching on `/_app/immutable/*`.

## How it is built

- Every page is prerendered (`src/routes/+layout.ts`). Data from the API, such as release catalogs and renders, is fetched in the browser after mount.
- `@sveltejs/adapter-static` writes the pages to `build/`, with `404.html`, which renders `src/routes/+error.svelte`. The Worker serves them (see Hosting). `src/hooks.server.ts` redirects the old page URLs under `vite dev`, as the Worker does in production.
- Pages live directly under `src/routes`. The root `+layout.svelte` adds the navbar and footer around every page, including `+error.svelte`.
- The portfolio is its own app, `frontends/portfolio-svelte`, on the personal domain. `/portfolio` here redirects to it (see `src/lib/legacy-redirects.ts`).
- Product pages are generated from JSON files in `src/lib/content/products/<category>/<slug>.json` and served at `/products/<category>/<slug>`.
- Images load straight from `https://assets.sedaia-designs.org`. Content and component props hold root-relative CDN paths such as `/images/headers/about-preview.avif`, and markup turns them into URLs with `cdnUrl` from `@sedaia/ui`. Never reference them as same-origin paths: the Worker only redirects those, which costs every image an extra round trip.
- Every page renders `PageMeta` from `@sedaia/ui/svelte` for its title, description, canonical URL on `https://www.sedaia-designs.org`, and Open Graph and Twitter card tags, built with `@sedaia/seoHelpers`. Link previews don't show AVIF, so pages without a JPEG, PNG, or WebP image share `DEFAULT_SHARE_IMAGE` from the package's `sites.ts`.
- The navbar, `Anchor`, global styles and fonts, `RenderModal`, and the CDN and renders helpers come from `packages/ui`, which `frontends/portfolio-svelte` and the admin panel share: components from `@sedaia/ui/svelte`, helpers from `@sedaia/ui`, and styles from `@sedaia/ui/styles/app.scss`. Links to the portfolio use `siteOrigins.portfolio`, which `vite.config.ts` points at the production portfolio in builds and the local one under `vite dev` and in tests.
- `/sitemap.xml` (`src/routes/sitemap.xml/+server.ts`) is prerendered from the route files, so new static pages are listed automatically. A new dynamic route fails the build until its paths are added to `dynamicRoutes` there.
- Typed API handlers live in `src/lib/api`. Download links use the API redirect routes, never CDN URLs built from bucket paths.
- The zone injects two Cloudflare scripts into every page: the Web Analytics beacon (`static.cloudflareinsights.com`, allowed in `script-src`, reporting to `/cdn-cgi/rum`) and Bot Fight Mode's JavaScript detections (inline, run by the Worker's nonce, may set `cf_clearance`). Page views also come from Cloudflare's request data, which the admin panel's Analytics page reads. Events such as `release.download` are sent with `@sedaia/analytics` (`src/lib/analytics.ts`) to `/v2/analytics/events`. Keep the privacy policy's Website Analytics section in step with what is sent.
- The Content Security Policy is set by `kit.csp` in `vite.config.ts`, as a `<meta>` tag with script hashes on every page, which the Worker sends as a header in production. Loading from a new origin (a script, image host, or API) requires adding it there. The other security headers come from the Worker.

## Tests

`test` runs two Vitest projects:

- `server`: `*.spec.ts` unit tests, the Worker's included, run in Node.
- `client`: `*.svelte.spec.ts` component tests run in headless Chromium through Playwright.

## Creations vs Products

Creations are finished projects, such as websites, renders, and art. Products are assets, plugins, and apps that are maintained and updated regularly, such as SACR and Blender Development builds.
