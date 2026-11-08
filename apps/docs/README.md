# Sedaia Docs

Product documentation for Sakura Character Rig (SACR), Blender Dev, and Sakura Rig Utilities, built with Astro 7 and Starlight for Cloudflare Workers. It is the `@sedaia/docs` project in this Nx workspace. The public site is `https://docs.sedaia-designs.org`.

## Local development

Install dependencies once with `pnpm install` at the repository root; this app has no lockfile of its own. Run tasks through Nx from the root:

| Task                                         | Command                               |
| -------------------------------------------- | ------------------------------------- |
| Dev server (http://localhost:4321)           | `npx nx run @sedaia/docs:dev`         |
| Production build to `dist/`                  | `npx nx run @sedaia/docs:build`       |
| Type and content diagnostics (`astro check`) | `npx nx run @sedaia/docs:typecheck`   |
| Lint                                         | `npx nx run @sedaia/docs:eslint:lint` |

`typecheck` depends on `build` in Nx because both regenerate `.astro/` and collide when run in parallel. After a build, `npx wrangler dev --config dist/server/wrangler.json` from this directory runs the built Worker locally. Do not use `preview` to check Worker specific routing.

### MDX and the Worker build

Rendering `.mdx` pages pulls Sätteri, Astro's Markdown processor, into the Worker bundle through its browser entry, which imports `@bruits/satteri-wasm32-wasi`. Two settings keep that working:

- The root `pnpm-workspace.yaml` sets `supportedArchitectures.cpu` to include `wasm32`, so pnpm installs the WASI package; without it the server build fails to resolve the import.
- `astro.config.mjs` sets the Cloudflare adapter's `prerenderEnvironment: 'node'`, because the WASI build cannot run inside workerd during prerendering.

Remove both only after confirming an MDX page still builds without them.

## Write documentation

Pages live in `src/content/docs/` as Markdown. Each file needs a `title` and should have a `description` in its frontmatter. The root page is `src/pages/index.astro`. Add SACR pages under `src/content/docs/sacr/`, Blender Dev pages under `src/content/docs/blender-dev/`, and Sakura Rig Utilities pages under `src/content/docs/rig-utilities/`. Version-specific pages go in the product's `versions/<version>/` folder; Blender Dev contributor material that does not belong to one release goes in `blender-dev/development/`. File paths become URLs: `sacr/example.md` becomes `/sacr/example/`.

Edit sidebar groups, labels, and order in `astro.config.mjs`. Use `sidebar.label` in a page's frontmatter to shorten its navigation label. Headings at levels 2 and 3 appear in the right hand “On this page” outline. Starlight generates canonical URLs from the `site` setting and builds a local Pagefind search index during the production build; search needs no hosted service. Test search in a built Worker rather than the Astro dev server.

Use Markdown by default and MDX only when a page imports a component. `src/components/TechnicalTooltip.astro` shows a term's technical name on hover and focus. Interactive islands are Svelte 5 components under `src/components/`, such as `ProjectFinder.svelte` on the home page, hydrated with the least eager suitable `client:` directive.

Theme styles start at `src/styles/docs.scss`, which loads the SCSS partials in `src/styles/partials/`. Edit tokens, shell, sidebar, article, home, and responsive rules in their matching partials. The business palette is mapped in `_tokens.scss` from the imported Tailwind color values to Starlight’s existing `--sl-*` tokens for light and dark themes. Astro compiles the entry stylesheet with the `sass` development dependency.

The initial pages deliberately mark unverified project details **Content needed**. Replace those notices only after confirming the facts. Do not add Business or Portfolio site documentation here.

## Versions

Each product is browsed as its own doc set, one version at a time, like docs.blender.org's manual. `src/lib/products.ts` lists the products and their versions and drives all of it:

- **Sidebar.** `src/route-middleware.ts` narrows each page's sidebar to its product's group from `astro.config.mjs`, keeping only the version being read (or the latest version, on pages outside `versions/`). Home and 404 list the products instead. Previous/next links are recomputed so they stay within the product and version. Product groups must keep the `label` from `products.ts`, and version groups must come from `versionSidebarGroups()`, because the middleware matches on both.
- **Version picker.** `src/components/DocsSidebar.astro` pins a picker to the bottom of the sidebar. Each version opens the same page in that version when it exists there, and that version's overview otherwise. It is plain links in a `<details>`, so it works without JavaScript.
- **Latest.** `/<product>/latest/<page>` redirects (302) to that page in the latest version: the version marked `current`, or the newest one when there is no stable release.
- **Search.** `src/components/DocsMarkdownContent.astro` adds Pagefind `product` and `version` filters, shown as checkboxes in the search dialog, and adds the version to result titles that do not already name it.

To add a version, create `src/content/docs/<product>/versions/<id>/index.md`, then add `{ id, label, status }` to the product's `versions` in `products.ts`, newest first. Statuses are `development`, `current` (the latest stable release, at most one per product), and `previous`. When a release ships, mark it `current` and change the release it replaces to `previous`; `/<product>/latest/` follows automatically.

## Routing

| Path                             | Behavior                                                                                                                                     |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `/v1/*`                          | Proxies methods, bodies, query strings, and upstream responses to `https://api.sedaia-designs.org/v1/*` in local development and production. |
| `/images/*`                      | Temporary 307 redirect to `https://assets.sedaia-designs.org/images/*`.                                                                      |
| `/downloads/*`                   | Temporary 307 redirect to `https://assets.sedaia-designs.org/downloads/*`.                                                                   |
| `/<product>/latest/*`            | Temporary 302 redirect to the same page in the product's latest version, preserving the query; 404 for unknown or unversioned products.      |
| `/creations/<four-digit-year>/*` | Permanent 308 redirect to the same path on `https://assets.sedaia-designs.org`; other paths return 404.                                      |

These are on demand Astro routes. `wrangler.jsonc` keeps the Worker first for the four API and CDN prefixes even if an asset shares a path. The API origin is always the public production API, including during local development. `rss.xml` is a minimal valid feed; add items when publish dates and update policy are available.

## Deployment

`npx nx run @sedaia/docs:build`, then `npx wrangler deploy --config dist/server/wrangler.json` from this directory, use the Cloudflare adapter and `wrangler.jsonc`. If Cloudflare Workers Builds is connected to this site, set its root directory to `apps/docs` in the monorepo and its build command to run from the repository root. Configure the `docs.sedaia-designs.org` custom domain on the Worker in Cloudflare and point its DNS record to the Worker. Confirm the public API and asset domains are reachable. No deployment is performed by this repository's build command.

Keep fonts, images, and other public assets in this repository or on approved Sedaia domains. Follow `CLAUDE.md` and the repository root `CLAUDE.md`, and use the root `add-project-font` skill when adding fonts.
