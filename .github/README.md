# Sedaia web platform

> [!IMPORTANT]
> **This is a read-only mirror.** Sedaia Designs develops this repository on its own Forgejo server, at [git.sedaia-designs.org/Sedaia-Designs/web-platform](https://git.sedaia-designs.org/Sedaia-Designs/web-platform). This GitHub copy is updated automatically from there.
>
> - External contributions aren't accepted, here or on Forgejo, and nobody watches this copy. Report security issues to [security@sedaia-designs.org](mailto:security@sedaia-designs.org); see [CONTRIBUTING.md](../CONTRIBUTING.md).
> - Clone from Forgejo for the latest code. The mirror can lag behind it, and it only carries `main`.
> - Anything pushed to this repository is overwritten by the next sync.

This pnpm and Nx workspace contains the Sedaia Designs websites, the API and its supporting Workers, the content database, and shared frontend packages.

## Projects

The workspace is split by what each project is: `frontends/` holds the sites and the admin panel, `services/` the Cloudflare Workers that serve the API and run in the background, and `packages/` the shared code. The database has its own top-level `database/` directory.

### Frontends

| Project                                | Location                     | Purpose                                             | Hosting                                        | Local development     |
| -------------------------------------- | ---------------------------- | --------------------------------------------------- | ---------------------------------------------- | --------------------- |
| Business (`@sedaia/business-svelte`)   | `frontends/business-svelte`  | Sedaia Designs website (SvelteKit, static)          | Cloudflare Workers, `www.sedaia-designs.org`   | http://localhost:3002 |
| Portfolio (`@sedaia/portfolio-svelte`) | `frontends/portfolio-svelte` | Sakura Sedaia's portfolio (SvelteKit)               | Cloudflare Workers, `www.sakura-sedaia.com`    | http://localhost:3003 |
| Docs (`@sedaia/docs`)                  | `frontends/docs`             | Product documentation and API reference (Starlight) | Cloudflare Workers, `docs.sedaia-designs.org`  | http://localhost:4321 |
| Admin (`@sedaia/sedaia-admin`)         | `frontends/sedaia-admin`     | Signed-in admin panel (SolidJS 2)                   | Cloudflare Workers, `admin.sedaia-designs.org` | http://localhost:3004 |

### Services

| Project                           | Location                 | Purpose                                                 | Hosting                                          | Local development     |
| --------------------------------- | ------------------------ | ------------------------------------------------------- | ------------------------------------------------ | --------------------- |
| API (`api-worker`)                | `services/api-worker`    | Public `/v1` and `/v2` API (Hono, Hyperdrive, Neon)     | Cloudflare Workers, `api.sedaia-designs.org`     | http://localhost:8080 |
| Uptime monitor (`uptime-worker`)  | `services/uptime-worker` | Minute-by-minute site checks and alert emails (Rust)    | Cloudflare Workers, `monitor.sedaia-designs.org` | —                     |
| Database backup (`backup-worker`) | `services/backup-worker` | Daily `pg_dump` of the content database to R2 (Rust)    | Cloudflare Workers and Containers                | —                     |
| Database (`database`)             | `database`               | Neon Postgres migrations, runner and local dev database | Neon                                             | `127.0.0.1:5432`      |

### Packages

| Package                            | Location              | Purpose                                                             |
| ---------------------------------- | --------------------- | ------------------------------------------------------------------- |
| UI (`@sedaia/ui`)                  | `packages/ui`         | Shared UI helpers, styles, fonts, and Svelte and SolidJS components |
| Icons (`@sedaia/icons`)            | `packages/icons`      | SVG icon set with Svelte and SolidJS components                     |
| API helpers (`@sedaia/api`)        | `packages/api`        | Fetch helpers and async request state for Svelte 5 and SolidJS 2    |
| Analytics (`@sedaia/analytics`)    | `packages/analytics`  | Client and wire protocol for analytics events sent to the API       |
| Types (`@sedaia/types`)            | `packages/types`      | Shared TypeScript types for database rows and API responses         |
| Lib (`@sedaia/lib`)                | `packages/lib`        | Shared runtime helpers, such as browser cookies                     |
| SEO helpers (`@sedaia/seoHelpers`) | `packages/seoHelpers` | Sitemap and link-preview metadata helpers                           |

The packages ship source and have no build step; each frontend or service compiles what it imports. Every project has its own README with its commands and details.

## Stack

- **Sites:** SvelteKit 3 and Svelte 5 with Sass and Vitest for the business and portfolio sites, Astro Starlight for the docs, and SolidJS 2 for the admin panel.
- **API:** A TypeScript Cloudflare Worker (Hono, `@hono/zod-openapi`) that reads Neon Postgres through Hyperdrive. `/v1` serves the public health, product download and render catalog routes; `/v2` adds the products, creations and analytics routes, the admin panel's `/v2/admin` routes, and `/v2/ci` for publishing releases from CI. The route contracts are published in the docs app's API reference at `/api/`.
- **Supporting Workers:** The uptime monitor and database backup are Rust Workers ([workers-rs](https://github.com/cloudflare/workers-rs)) in a Cargo workspace (`Cargo.toml`), deployed separately from the API.
- **Images:** Served from the CDN at `assets.sedaia-designs.org` (Cloudflare R2).

## Getting started

Install dependencies at the repository root with `pnpm install`. The root lockfile covers the whole workspace. The Rust Workers also need `rustup` with the `wasm32-unknown-unknown` target and `worker-build`.

Run commands from the repository root:

```sh
npx nx run @sedaia/business-svelte:dev
npx nx run @sedaia/portfolio-svelte:dev
npx nx run @sedaia/docs:dev
npx nx run @sedaia/sedaia-admin:dev
npx nx run api-worker:dev

npx nx run-many -t build
npx nx run-many -t test
```

Use `npx nx show projects` and `npx nx show project <name>` to inspect the available projects and targets.

The API needs `services/api-worker/.env` for local development. See [the API README](../services/api-worker/README.md) for setup, route conventions, and deployment.

The local Vite servers proxy the API's public routes (`/v1/` and the public `/v2` trees) to the local API on port 8080, so browser API calls use same-origin paths. In production, the sites reach the API through a service binding.

## Content data

The `database` directory holds the Neon Postgres migrations, their runner, and a disposable local PostgreSQL for development. See [the database README](../database/README.md) for migrations and the local database.

## CI and releases

CI runs on Forgejo Actions at `git.sedaia-designs.org` (`.forgejo/workflows/ci.yml`): lint, build, typecheck and test for every project, plus a version-bump check on pull requests. On a push to `main`, CI deploys each Cloudflare Worker whose `package.json` version was raised, API first, and tags the deployment. See [Releasing the Workers](../docs/releasing.md).

## History

The API was previously a Kotlin Ktor service on Google App Engine. It was retired after the Workers migration; its source is in Git under the `archive/ktor-api` tag.

The original SolidJS apps and packages were retired after the SvelteKit cutover. Their source is in `archive/solidjs-2026-11-05.tar.gz` and in Git history.

## Site terms and privacy

The business site publishes [Terms and Conditions](../frontends/business-svelte/src/routes/legal/terms/+page.svelte) at `/legal/terms`. Its render use terms allow noncommercial sharing with credit to Sedaia Designs and a link to the original page when shared online. Commercial reuse and use for AI training or datasets are not authorized by Sedaia Designs. The terms also distinguish the original work of Sedaia Designs from Minecraft assets owned by Mojang and Microsoft, and state that the site is unofficial.

The [web privacy policy](../frontends/business-svelte/src/routes/legal/privacy/+page.svelte) lives under `/legal/privacy`. It covers the website's analytics, its API on Cloudflare Workers, its Neon database, and Cloudflare R2 image delivery. Plugins and other downloadable programs may have separate, platform-specific policies under the legal routes. The admin panel has its own [privacy notice](../frontends/sedaia-admin/src/pages/public/Privacy.tsx) at `/privacy` on the panel.

## Contributing

This repository doesn't accept external contributions. To report a security issue, email [security@sedaia-designs.org](mailto:security@sedaia-designs.org). See [CONTRIBUTING.md](../CONTRIBUTING.md).
