# Sedaia Docs

Product documentation for Sakura Character Rig (SACR), Blender Dev, and Sakura Rig Utilities, plus the reference for the public Sedaia API, built with Astro 7 and Starlight and deployed on Vercel. It is the `@sedaia/docs` project in this Nx workspace. The public site is `https://docs.sedaia-designs.org`.

## Local development

Install dependencies once with `pnpm install` at the repository root; this app has no lockfile of its own. Run tasks through Nx from the root:

| Task                                         | Command                               |
| -------------------------------------------- | ------------------------------------- |
| Dev server (http://localhost:4321)           | `npx nx run @sedaia/docs:dev`         |
| Production build to `dist/`                  | `npx nx run @sedaia/docs:build`       |
| Type and content diagnostics (`astro check`) | `npx nx run @sedaia/docs:typecheck`   |
| Lint                                         | `npx nx run @sedaia/docs:eslint:lint` |

`typecheck` depends on `build` in Nx because both regenerate `.astro/` and collide when run in parallel. The build writes the Vercel Build Output to `.vercel/output/` (static pages, the Pagefind index, and one function); Nx caches that folder. The redirects and the `/v1` proxy in `vercel.json` only run on Vercel, so check them on a preview deployment, or with `vercel dev` from this directory once the project is linked. `preview` does not apply them.

The root `pnpm-workspace.yaml` overrides `@emnapi/core` and `@emnapi/runtime` to 1.x. Without that, the 2.0 beta that `@astrojs/vercel` brings in reaches `@astrojs/check` and crashes `typecheck`.

## Write documentation

Pages live in `src/content/docs/` as Markdown. Each file needs a `title` and should have a `description` in its frontmatter. The root page is `src/pages/index.astro`. Add SACR pages under `src/content/docs/sacr/`, Blender Dev pages under `src/content/docs/blender-dev/`, and Sakura Rig Utilities pages under `src/content/docs/rig-utilities/`. Version-specific pages go in the product's `versions/<version>/` folder; Blender Dev contributor material that does not belong to one release goes in `blender-dev/development/`. File paths become URLs: `sacr/example.md` becomes `/sacr/example/`.

Edit sidebar groups, labels, and order in `astro.config.mjs`. Use `sidebar.label` in a page's frontmatter to shorten its navigation label. Headings at levels 2 and 3 appear in the right hand “On this page” outline. Starlight generates canonical URLs from the `site` setting and builds a local Pagefind search index during the production build; search needs no hosted service. Test search in a production build or a Vercel preview rather than the Astro dev server.

Use Markdown by default and MDX only when a page imports a component. `src/components/TechnicalTooltip.astro` shows a term's technical name on hover and focus. Interactive islands are Svelte 5 components under `src/components/`, such as `ProjectFinder.svelte` on the home page, hydrated with the least eager suitable `client:` directive.

Theme styles start at `src/styles/docs.scss`, which loads the SCSS partials in `src/styles/partials/`. Edit tokens, shell, sidebar, article, home, and responsive rules in their matching partials. The business palette is mapped in `_tokens.scss` from the imported Tailwind color values to Starlight’s existing `--sl-*` tokens for light and dark themes. Astro compiles the entry stylesheet with the `sass` development dependency.

The initial pages deliberately mark unverified project details **Content needed**. Replace those notices only after confirming the facts. Do not document the Business or Portfolio apps: they are presentation-only frontends, and the API, documented in the API reference below, is the project's only data interface.

## API reference

There are two references, one per API version, both generated at build time by the `starlight-openapi` plugin from committed OpenAPI documents. Both files are inputs of this app's Nx `build` target.

- `/api/` documents `/v1` from `apps/api-worker/openapi.json`. It has an overview, one page per tag, and one page per operation at `/api/operations/<operationId>/`, each with its parameters, response schemas and request snippets.
- `/api/v2/` documents `/v2` from `apps/api-worker/openapi-v2.json`, laid out the same way at `/api/v2/operations/<operationId>/`. It covers the public catalogs (health, creations, products) and the CI publishing routes, but not the admin panel's `/v2/admin` routes.

The pages are not written by hand. For `/v1`, their text comes from the document description, server and tag descriptions in `apps/api-worker/src/lib/openapi.ts`, each route's `createRoute()` definition, and the `.openapi()` descriptions on the Zod schemas in `src/v1/schemas.ts`. For `/v2`, it comes from `apps/api-worker/src/v2/openapi/document.ts` and `schemas.ts`. After changing any of them, run `npx nx run api-worker:openapi` and commit both regenerated files. The API's tests fail when either is out of date.

`src/route-middleware.ts` gives API pages a sidebar of Home and both API reference groups, and adds a link to each reference to the home sidebar. The plugin's own middleware runs after it and fills in those groups.

Changes to `apps/api-worker/openapi.json` or `openapi-v2.json` on `main` redeploy the docs; see **Skipping builds** under Deployment.

## Versions

Each product is browsed as its own doc set, one version at a time, like docs.blender.org's manual. `src/lib/products.ts` lists the products and their versions and drives all of it:

- **Sidebar.** `src/route-middleware.ts` narrows each page's sidebar to its product's group from `astro.config.mjs`, keeping only the version being read (or the latest version, on pages outside `versions/`). Home and 404 list the products instead. Previous/next links are recomputed so they stay within the product and version. Product groups must keep the `label` from `products.ts`, and version groups must come from `versionSidebarGroups()`, because the middleware matches on both.
- **Version picker.** `src/components/DocsSidebar.astro` pins a picker to the bottom of the sidebar. Each version opens the same page in that version when it exists there, and that version's overview otherwise. It is plain links in a `<details>`, so it works without JavaScript.
- **Latest.** `/<product>/latest/<page>` redirects (302) to that page in the latest version: the version marked `current`, or the newest one when there is no stable release.
- **Search.** `src/components/DocsMarkdownContent.astro` adds Pagefind `product` and `version` filters, shown as checkboxes in the search dialog, and adds the version to result titles that do not already name it.

To add a version, create `src/content/docs/<product>/versions/<id>/index.md`, then add `{ id, label, status }` to the product's `versions` in `products.ts`, newest first. Statuses are `development`, `current` (the latest stable release, at most one per product), and `previous`. When a release ships, mark it `current` and change the release it replaces to `previous`; `/<product>/latest/` follows automatically.

## Routing

| Path                             | Behavior                                                                                                                                 |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `/v1/*`                          | `vercel.json` rewrite (proxy) to `https://api.sedaia-designs.org/v1/*`, preserving the method, body, and query string.                   |
| `/images/*`                      | `vercel.json` temporary (307) redirect to `https://assets.sedaia-designs.org/images/*`.                                                  |
| `/downloads/*`                   | `vercel.json` temporary (307) redirect to `https://assets.sedaia-designs.org/downloads/*`.                                               |
| `/creations/<four-digit-year>/*` | `vercel.json` permanent (308) redirect to the same path on `https://assets.sedaia-designs.org`; other paths get the 404 page.            |
| `/<product>/latest/*`            | Astro route run as a Vercel Function: 302 to the same page in the product's latest version, keeping the query; 404 for unknown products. |

Vercel applies `vercel.json` redirects before static files, and rewrites when no static file matches; no page lives under those prefixes. The API origin is always the public production API. `rss.xml` is a minimal valid feed; add items when publish dates and update policy are available.

## Deployment

The site is a Vercel project using the `@astrojs/vercel` adapter, set up like the Business and Portfolio projects:

- **Root Directory:** `apps/docs`. Leave "Include files outside the root directory" enabled so the build can reach the workspace root.
- **Framework, build command:** set by `apps/docs/vercel.json` (`astro`, `npx nx run @sedaia/docs:build`). Vercel installs from the root `pnpm-lock.yaml`.
- **Node.js:** 24.x. The function runs on Node 24.
- **Domain:** add `docs.sedaia-designs.org` to the project, then change its DNS record from the Cloudflare Worker to the record Vercel shows. Remove the Worker's custom domain afterwards.
- **Skipping builds:** the `ignoreCommand` in `vercel.json` runs `scripts/vercel-ignore-build.sh` (at the repository root), which deploys only when `apps/docs`, `apps/api-worker/openapi.json`, `apps/api-worker/openapi-v2.json`, or the docs app's dependency entry in `pnpm-lock.yaml` changed since the last successful deployment. It overrides the dashboard's Ignored Build Step setting. Use Redeploy in the Vercel dashboard to ship anything else, such as a transitive-only dependency patch.

Confirm the public API and asset domains are reachable from the deployment.

Keep fonts, images, and other public assets in this repository or on approved Sedaia domains. Follow `CLAUDE.md` and the repository root `CLAUDE.md`, and use the root `add-project-font` skill when adding fonts.
