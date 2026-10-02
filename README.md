# Sedaia web platform

This pnpm and Nx workspace contains two SolidJS 2 applications and a shared package:

| Project       | Location                | Local development         |
| ------------- | ----------------------- | ------------------------- |
| Business      | `apps/business`         | http://localhost:3000     |
| Portfolio     | `apps/portfolio`        | http://localhost:3001     |
| Async helpers | `packages/asyncHelpers` | Shared TypeScript package |

The applications use SolidJS 2, Vite, file system routing, Sass, PostCSS with Autoprefixer, ESLint, and Prettier. Each app builds a static site into its `dist/client` directory.

Install once at the repository root with `pnpm install`. Use the root lockfile for all workspace projects.

```sh
pnpm nx run @sedaia/business:dev
pnpm nx run @sedaia/portfolio:dev
pnpm nx run-many -t build
pnpm nx run-many -t test
pnpm nx run-many -t format:check
```

Use `pnpm nx show projects` and `pnpm nx show project <name>` to inspect the available projects and targets.


## Future Plans

This Repository will eventually be built out to include a Gradle built KTOR Api and a Postgressql database. Those are currently postponed until the Websites themselves have sufficient structuring using internal asset libraries for each.

Currently, the plan is that the KTOR API will be hosted on Google Cloud, Postgress for Metadata, and object storage hosted on Cloudflare R2.