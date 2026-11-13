# Sedaia web platform

This pnpm and Nx workspace contains the Sedaia Designs websites, a Ktor API, and shared frontend packages:

| Project                                | Location                | Purpose                                                             | Local development     |
| -------------------------------------- | ----------------------- | ------------------------------------------------------------------- | --------------------- |
| Business (`@sedaia/business-svelte`)   | `apps/business-svelte`  | Sedaia Designs website                                              | http://localhost:3002 |
| Portfolio (`@sedaia/portfolio-svelte`) | `apps/portfolio-svelte` | Portfolio website                                                   | http://localhost:3003 |
| Docs (`@sedaia/docs`)                  | `apps/docs`             | Product documentation (Astro Starlight)                             | http://localhost:4321 |
| Admin (`@sedaia/sedaia-admin`)         | `apps/sedaia-admin`     | Admin panel (SolidJS 2)                                             | http://localhost:3004 |
| API (`api`)                            | `apps/api`              | GCloud Ktor service                                                 | http://localhost:8080 |
| UI (`@sedaia/ui`)                      | `packages/ui`           | Shared UI helpers, styles, fonts, and Svelte and SolidJS components | —                     |
| Icons (`@sedaia/icons`)                | `packages/icons`        | SVG icon set with Svelte and SolidJS components                     | —                     |
| SEO helpers (`@sedaia/seoHelpers`)     | `packages/seoHelpers`   | Sitemap and link-preview metadata helpers                           | —                     |

The business and portfolio sites use SvelteKit, Svelte 5, Sass, and Vitest, and deploy to Vercel with `@sveltejs/adapter-vercel`. Each app has its own Vercel project and `vercel.json`. The API uses Kotlin, Ktor, Gradle, and Java 21. It serves health and project download catalog routes under `/v1`. Each app deploys from `main` only when it, or something it is built from, changes: the API through the **Deploy API** GitHub workflow (`apps/api/**`), and the Vercel projects through `scripts/vercel-ignore-build.sh`.

The original SolidJS apps and packages were retired after the SvelteKit cutover. Their source is in `archive/solidjs-2026-11-05.tar.gz` and in Git history.

The Blog and Documentation Wiki's are currently undecided on the technology to be used.

## Getting started

Install frontend dependencies at the repository root with `pnpm install`. Use the root lockfile for the frontend workspace. Java 21 is required for the API; its Gradle wrapper is included in `apps/api`.

Run these commands from the repository root:

```sh
npx nx run @sedaia/business-svelte:dev
npx nx run @sedaia/portfolio-svelte:dev
npx nx run api:serve

npx nx run-many -t build
npx nx run-many -t test
```

Use `npx nx show projects` and `npx nx show project <name>` to inspect the available projects and targets.

The API build writes `apps/api/build/libs/sedaia-api-all.jar`. See [the API README](apps/api/README.md) for service setup, App Engine staging, and deployment details.

## Content data

The `database` directory contains SQL schemas for legacy content documents and the project catalog. Import scripts in `database/scripts` load data into Neon Postgres. See [the database README](database/README.md) for the schema and import commands. The API route contracts are described in [the API README](apps/api/README.md).

Both local Vite servers proxy `/v1/` to the local API on port 8080, and each app's `vercel.json` rewrites `/v1/` to `api.sedaia-designs.org`,
so browser API calls can use same-origin paths. Images load directly from the CDN at `assets.sedaia-designs.org`.

## Site terms and privacy

The business site publishes [Terms and Conditions](apps/business-svelte/src/routes/legal/terms/+page.svelte) at `/legal/terms`. Its render use terms allow noncommercial sharing with credit to Sedaia Designs and a link to the original page when shared online. Commercial reuse and use for AI training or datasets are not authorized by Sedaia Designs. The terms also distinguish the original work of Sedaia Designs from Minecraft assets owned by Mojang and Microsoft, and state that the site is unofficial.

The [web privacy policy](apps/business-svelte/src/routes/legal/privacy/+page.svelte) lives under `/legal/privacy`. It explains how the website uses of Vercel Web Analytics and its Google Cloud API, Neon database, and Cloudflare R2 image delivery. This policy covers the website; plugins and other downloadable programs may have separate, platform-specific policies under the legal routes.
