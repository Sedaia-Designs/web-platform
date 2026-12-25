# Sedaia web platform

This pnpm and Nx workspace contains the Sedaia Designs websites, the API, and shared frontend packages:

| Project                                | Location                | Purpose                                                             | Local development     |
| -------------------------------------- | ----------------------- | ------------------------------------------------------------------- | --------------------- |
| Business (`@sedaia/business-svelte`)   | `apps/business-svelte`  | Sedaia Designs website                                              | http://localhost:3002 |
| Portfolio (`@sedaia/portfolio-svelte`) | `apps/portfolio-svelte` | Portfolio website                                                   | http://localhost:3003 |
| Docs (`@sedaia/docs`)                  | `apps/docs`             | Product documentation (Astro Starlight)                             | http://localhost:4321 |
| Admin (`@sedaia/sedaia-admin`)         | `apps/sedaia-admin`     | Admin panel (SolidJS 2)                                             | http://localhost:3004 |
| API (`api-worker`)                     | `apps/api-worker`       | Public API on Cloudflare Workers                                    | http://localhost:8080 |
| UI (`@sedaia/ui`)                      | `packages/ui`           | Shared UI helpers, styles, fonts, and Svelte and SolidJS components | —                     |
| Icons (`@sedaia/icons`)                | `packages/icons`        | SVG icon set with Svelte and SolidJS components                     | —                     |
| SEO helpers (`@sedaia/seoHelpers`)     | `packages/seoHelpers`   | Sitemap and link-preview metadata helpers                           | —                     |

The business and portfolio sites use SvelteKit, Svelte 5, Sass, and Vitest, and deploy to Vercel with `@sveltejs/adapter-vercel`. Each app has its own Vercel project and `vercel.json`. The API is a TypeScript Cloudflare Worker (Hono, `@hono/zod-openapi`) that reads Neon Postgres through Hyperdrive. It serves health, product download catalog, and render catalog routes under `/v1` at `api.sedaia-designs.org`, and deploys with `npx nx run api-worker:deploy`. The admin panel is a second Worker, deployed with `npx nx run @sedaia/sedaia-admin:deploy`. The Vercel projects deploy from `main` only when they, or something they are built from, change, through `scripts/vercel-ignore-build.sh`.

The API was previously a Kotlin Ktor service on Google App Engine. It was retired after the Workers migration; its source is in Git under the `archive/ktor-api` tag.

The original SolidJS apps and packages were retired after the SvelteKit cutover. Their source is in `archive/solidjs-2026-11-05.tar.gz` and in Git history.

The Blog and Documentation Wiki's are currently undecided on the technology to be used.

## Getting started

Install frontend dependencies at the repository root with `pnpm install`. Use the root lockfile for the whole workspace, including the API.

Run these commands from the repository root:

```sh
npx nx run @sedaia/business-svelte:dev
npx nx run @sedaia/portfolio-svelte:dev
npx nx run api-worker:dev

npx nx run-many -t build
npx nx run-many -t test
```

Use `npx nx show projects` and `npx nx show project <name>` to inspect the available projects and targets.

The API needs `apps/api-worker/.env` for local development. See [the API README](apps/api-worker/README.md) for setup, route conventions, and deployment.

## Content data

The `database` directory holds the Neon Postgres migrations, their runner, and a disposable local PostgreSQL for development. See [the database README](database/README.md) for migrations and the local database. The API route contracts are published in the docs app's API reference at `/api/`.

Both local Vite servers proxy `/v1/` to the local API on port 8080, and each app's `vercel.json` rewrites `/v1/` to `api.sedaia-designs.org`,
so browser API calls can use same-origin paths. Images load directly from the CDN at `assets.sedaia-designs.org`.

## Site terms and privacy

The business site publishes [Terms and Conditions](apps/business-svelte/src/routes/legal/terms/+page.svelte) at `/legal/terms`. Its render use terms allow noncommercial sharing with credit to Sedaia Designs and a link to the original page when shared online. Commercial reuse and use for AI training or datasets are not authorized by Sedaia Designs. The terms also distinguish the original work of Sedaia Designs from Minecraft assets owned by Mojang and Microsoft, and state that the site is unofficial.

The [web privacy policy](apps/business-svelte/src/routes/legal/privacy/+page.svelte) lives under `/legal/privacy`. It explains how the website uses Vercel Web Analytics, its API on Cloudflare Workers, its Neon database, and Cloudflare R2 image delivery. This policy covers the website; plugins and other downloadable programs may have separate, platform-specific policies under the legal routes. The admin panel has its own [privacy notice](apps/sedaia-admin/src/pages/public/Privacy.tsx) at `/privacy` on the panel.
