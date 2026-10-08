# Sedaia web platform

This pnpm and Nx workspace contains the Sedaia Designs websites, a Ktor API, and shared frontend packages:

| Project                                | Location                | Purpose                                      | Local development     |
|----------------------------------------|-------------------------|----------------------------------------------|-----------------------|
| Business (`@sedaia/business`)          | `apps/business`         | Sedaia Designs website                       | http://localhost:3000 |
| Portfolio (`@sedaia/portfolio`)        | `apps/portfolio`        | Portfolio website                            | http://localhost:3001 |
| API (`api`)                            | `apps/api`              | GCloud Ktor service                          | http://localhost:8080 |
| UI (`ui`)                              | `packages/ui`           | Shared SolidJS components, icons, and styles | —                     |
| Async helpers (`@sedaia/asyncHelpers`) | `packages/asyncHelpers` | Shared TypeScript fetch helpers              | —                     |
| CDN helpers (`@sedaia/cdnHelpers`)     | `packages/cdnHelpers`   | SolidJS CDN asset components and helpers     | —                     |

The portfolio and business sites use SolidJS 2, Vite, file system routing, Sass, PostCSS, and Vitest. Each builds a static site into its `dist/client` directory. The API uses Kotlin, Ktor, Gradle, and Java 21. It serves health and project download catalog routes under `/v1`.

The Blog and Documentation Wiki's are currently undecided on the technology to be used.
## Getting started

Install frontend dependencies at the repository root with `pnpm install`. Use the root lockfile for the frontend workspace. Java 21 is required for the API; its Gradle wrapper is included in `apps/api`.

Run these commands from the repository root:

```sh
npx nx run @sedaia/business:dev
npx nx run @sedaia/portfolio:dev
npx nx run api:serve

npx nx run-many -t build
npx nx run-many -t test
```

Use `npx nx show projects` and `npx nx show project <name>` to inspect the available projects and targets.

The API build writes `apps/api/build/libs/sedaia-api-all.jar`. See [the API README](apps/api/README.md) for service setup, App Engine staging, and deployment details.

## Content data

The `database` directory contains SQL schemas for legacy content documents and the project catalog. Import scripts in `apps/business/scripts` load data into Neon Postgres. See [the database README](database/README.md) for the schema and import commands. The API route contracts are described in [the API README](apps/api/README.md).

The business site's local Vite server proxies `/images/` and `/downloads/` to `assets.sedaia-designs.org`.
Both local Vite servers and the Vercel deployment proxy `/v1/` to `api.sedaia-designs.org`,
so browser API calls can use same-origin paths.

## Site terms and privacy

The business site publishes [Terms and Conditions](apps/business/src/routes/terms-and-conditions.tsx) at `/terms-and-conditions`. Its render use terms allow noncommercial sharing with credit to Sedaia Designs and a link to the original page when shared online. Commercial reuse and use for AI training or datasets are not authorized by Sedaia Designs. The terms also distinguish the original work of Sedaia Designs from Minecraft assets owned by Mojang and Microsoft, and state that the site is unofficial.

The [web privacy policy](apps/business/src/routes/privacy-policies/web.tsx) lives under `/privacy-policies/web`. It explains how the website uses of Vercel Web Analytics and its Google Cloud API, Neon database, and Cloudflare R2 image delivery. This policy covers the website; plugins and other downloadable programs may have separate, platform-specific policies under the privacy-policies route.
