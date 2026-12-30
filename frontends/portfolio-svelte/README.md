# Sakura Sedaia portfolio (SvelteKit)

Sakura Sedaia's portfolio on the personal domain, built with SvelteKit 3 and Svelte 5. Run commands from the repository root:

```sh
npx nx run @sedaia/portfolio-svelte:dev
npx nx run @sedaia/portfolio-svelte:build
npx nx run @sedaia/portfolio-svelte:test
npx nx run @sedaia/portfolio-svelte:typecheck
npx nx run @sedaia/portfolio-svelte:eslint:lint
npx nx run @sedaia/portfolio-svelte:deploy
```

The development server uses http://localhost:3003. It proxies `/v1/` and `/v2/creations/` to the local API on port 8080, and its navbar links to the business site at http://localhost:3002. It doesn't redirect unknown paths to the business site; only the Worker does.

To try the built site in its Worker, run the local API, build, then `npx wrangler dev` in this directory. The `API` binding connects to the local `sedaia-api`.

## Hosting

The site is the `sedaia-portfolio` Cloudflare Worker (`wrangler.jsonc`), with static assets, on the custom domains `www.sakura-sedaia.com` and `sakura-sedaia.com`. CI deploys it when its `package.json` version is bumped (`docs/releasing.md`). `deploy` builds, tests, typechecks and lints, then runs `wrangler deploy`; ask before deploying by hand, because it changes the live site. There is no dev host and there are no preview URLs.

The Worker (`worker/index.ts`, tested in `worker/index.spec.ts`) runs before the static files for every request, because Cloudflare applies neither `_headers` nor `_redirects` to a Worker's responses. It:

- sends the apex `sakura-sedaia.com` to `https://www.sakura-sedaia.com` with a 308;
- passes `/v1/*` and `/v2/creations/*` to `sedaia-api` over a service binding, so `/v2/admin` and `/v2/ci` stay off this origin. What the API marks cacheable with `CDN-Cache-Control` is kept in Cloudflare's cache for that long with the API's `Cache-Tag`, so the admin panel's purges reach it;
- moves each page's CSP from its `<meta>` tag into a `Content-Security-Policy` header, adding `frame-ancestors 'none'` and a fresh `script-src` nonce, which Cloudflare puts on any inline script the zone injects, such as Bot Fight Mode's. Pages are always fetched whole and sent without `ETag`, so a 304 never pairs an old page with a new nonce;
- redirects every path without a file to the same path on the business site with a 308 (`src/lib/business-redirect.ts`), except SvelteKit's own `/_app/` files, which 404;
- lets browsers keep `/_app/immutable/` files for a year, and adds `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy` and `Permissions-Policy` to every response.

## How it is built

- The portfolio (`src/routes/+page.svelte`) is the site's only page. It is prerendered, along with `/sitemap.xml` and `/robots.txt`; the latest renders are fetched from the API in the browser after mount.
- `@sveltejs/adapter-static` writes the prerendered files to `build/`, which the Worker serves.
- The navbar, `Anchor`, global styles and fonts, `RenderModal`, `PageMeta`, and the CDN and renders helpers come from `packages/ui`, shared with `frontends/business-svelte` and the admin panel: components from `@sedaia/ui/svelte`, helpers from `@sedaia/ui`, and styles from `@sedaia/ui/styles/app.scss`. Links to the business site use `siteOrigins.business`, which `vite.config.ts` points at the production business site for `vite build` and the local one otherwise. The canonical URL is always `https://www.sakura-sedaia.com/`.
- Images load from `https://assets.sedaia-designs.org` through `cdnUrl`; never reference them as same-origin paths.
- The site sends no analytics of its own.
- The Content Security Policy is set by `kit.csp` in `vite.config.ts`, as in the business app. Loading from a new origin requires adding it there.

## Tests

`test` runs two Vitest projects:

- `server`: `*.spec.ts` unit tests, the Worker's included, run in Node.
- `client`: `*.svelte.spec.ts` component tests run in headless Chromium through Playwright.
