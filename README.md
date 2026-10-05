# Sedaia web platform

This pnpm and Nx workspace contains the Sedaia Designs websites, a Ktor API, and shared frontend packages:

| Project                                | Location                | Purpose                                      | Local development     |
|----------------------------------------|-------------------------|----------------------------------------------|-----------------------|
| Business (`@sedaia/business`)          | `apps/business`         | Sedaia Designs website                       | http://localhost:3000 |
| Portfolio (`@sedaia/portfolio`)        | `apps/portfolio`        | Portfolio website                            | http://localhost:3001 |
| API (`api`)                            | `apps/api`              | GCloud Ktor service                          | http://localhost:8080 |
| UI (`ui`)                              | `packages/ui`           | Shared SolidJS components, icons, and styles | —                     |
| Async helpers (`@sedaia/asyncHelpers`) | `packages/asyncHelpers` | Shared TypeScript fetch helpers              | —                     |

The websites use SolidJS 2, Vite, file system routing, Sass, PostCSS, and Vitest. Each builds a static site into its `dist/client` directory. The API uses Kotlin, Ktor, Gradle, and Java 21. It serves health and project download catalog routes under `/v1`.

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
