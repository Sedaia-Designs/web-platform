# Sedaia API

Ktor API starter for Google App Engine Standard. The health endpoint is `GET /v1/health`, returning `{"status":"ok"}`.

The API began from the [Ktor Maven App Engine sample](https://github.com/ktorio/ktor-samples/tree/main/maven-google-appengine-standard), whose Apache 2.0 license is preserved in [LICENSE](LICENSE). It now uses a Gradle build and an executable Netty JAR.

## Source layout

`Application.kt` assembles the server and mounts the versioned route trees.
Helpers shared by every API version live in `src/main/kotlin/lib/` (package
`org.sedaiadesigns.api.lib`): `ConfigureServerPlugins.kt` installs CORS and the
plugin configuration in `lib/plugins/` (request logging, JSON serialization and
structured error responses), `lib/exceptions/` defines the error types routes
throw, and `CachedValue.kt` and `SecretManager.kt` are general utilities.

All `/v1` code lives in `src/main/kotlin/v1/` (package `org.sedaiadesigns.api.v1`),
with its tests in `src/test/kotlin/v1/`. `v1/Routes.kt` mounts the health, product
and creation routes. Each catalog has its own route file under `v1/routes/`, with
database access in `v1/lib/projects/` and shared connection setup in
`v1/lib/ProjectRoutesShared.kt`. `/v2` is written by hand in `src/main/kotlin/v2/`.
The API is a standalone service and does not
serve the site's frontend.

The API permits browser requests from the business and portfolio sites at
`https://sedaia-designs.org` and `https://sakura-sedaia.com`, their `dev`
subdomains, the docs at `https://docs.sedaia-designs.org`, the admin panel at
`https://admin.sedaia-designs.org`, and the local
dev servers on `localhost` and `127.0.0.1`: Business (3002), Portfolio (3003),
Admin (3004), and Docs (4321). Other origins
are rejected. Update the allowlist in `lib/ConfigureServerPlugins.kt` when a
frontend moves to a different origin.

## Response caching

The sites reach the API through Vercel rewrites of `/v1/*`, and Vercel's CDN caches
those responses so readers rarely wait on an App Engine cold start. The
`PublicCacheHeaders` route plugin (`lib/plugins/PublicCacheHeaders.kt`) is installed on
`/v1/products`, `/v1/creations` and `/v1/openapi.json`. Their successful `GET` responses
and download redirects send `Cache-Control: public, max-age=60` for browsers and
`CDN-Cache-Control: public, max-age=300, stale-while-revalidate=86400` for the CDN, which
serves a stale copy for up to a day while it fetches a fresh one in the background.
`/v1/health` and error responses send no cache headers. New routes that serve public,
rarely changing data should sit under a route that installs the plugin.

Each site's `vercel.json` opts its production host into caching external rewrites
(`x-vercel-enable-rewrite-caching: 1`) and tags the responses `api-v1`; the dev hosts opt
out so `api:deploy-dev` changes show up at once. Together with the API's five-minute
in-memory catalog cache, a database change can take about ten minutes to reach readers.
To publish one sooner, run `vercel cache invalidate --tag api-v1` in each site's Vercel
project, or invalidate the tag under **CDN → Caches** in the dashboard, after the API's
cache has expired. Requests sent straight to `api.sedaia-designs.org`, such as the
deploy smoke check, bypass the Vercel cache.

## Public project routes

`GET /v1/project/sakura-character-rig` returns the full SACR catalog. Branch,
major, and version routes list the available releases and builds. The build route
redirects to the published archive, and its `/sha` suffix returns the file's
SHA-256 digest. `/{branch}/latest` returns the first release in the catalog's
newest-first order.
Catalog artifact paths start with their program directory (`blender/` for SACR,
`jetbrains/` for Blender Development). The API adds `/downloads/` when building
redirect URLs. `SACR_CDN_ORIGIN` and `BLENDER_DEVELOPMENT_CDN_ORIGIN`, when set,
specify only the CDN origin.
Each catalog build includes `buildKey` for the redirect route; its display
`label` may differ from that key. Historical migrations `011` and `012`
provide the build key and Pack, Standard, Lite ordering. Their checksums and
upgrade SQL are retained in `database/historical-migrations.json`; use the
release procedure in `database/README.md` for existing databases.

`GET /v1/project/blender-development` returns the Blender Development catalog.
`/{branch}` lists majors, `/{branch}/{major}` lists artifacts, and
`/{branch}/{major}/{download_artifact}` redirects to the archive. Available
branches are `beta` and `canary`, with major keys such as `B1` and `C0`.
`/{branch}/latest` returns the artifact with the highest semantic version in
that branch. The response reads `blender_development_download_catalog`, whose
artifacts include exact `sizeBytes` and `sha256` values.

## Requirements

Java 21 is used to compile and run the API. The Gradle wrapper can provision a Java 21 toolchain on machines with a supported Java runtime. To deploy, configure the Google Cloud CLI and its App Engine Java component for the intended project.

## Workspace commands

From the workspace root:

```sh
npx nx run api:test
npx nx run api:build
npx nx run api:serve
```

The local server listens on port 8080 by default and accepts `PORT` to override it. The fat JAR is written to `apps/api/build/libs/sedaia-api-all.jar`.

## Reading a Google Cloud secret

`lib/SecretManager.kt` provides `readSecret(projectId, secretId, versionId)`.
The project catalog pool uses `DATABASE_URL` when set; otherwise it reads
`readSecret("sedaia-platform-api", "neon-database-url", "1")` once on first use.
The helper uses Application Default Credentials: App Engine uses the running
version's service account, while local execution requires local Google Cloud
credentials with access to the secret. Grant that identity Secret Manager Secret
Accessor on the individual secret. The helper does not log the secret.

To stage the App Engine Java 21 application locally:

```sh
npx nx run api:appengine-stage
```

Deployment is a separate operation from `apps/api` with `./gradlew appengineDeploy` after selecting the Google Cloud project. The App Engine descriptor is `src/main/appengine/app.yaml`.

## Dev API version

The `dev.sedaia-designs.org` and `dev.sakura-sedaia.com` sites send `/v1` requests to the App Engine version named `dev`, at `https://dev-dot-sedaia-platform-api.uc.r.appspot.com` (see the rewrites in the root `vercel.json`). To update it, run:

```sh
npx nx run api:deploy-dev
```

The target builds and stages the API, deploys it as version `dev` with `--no-promote`, and runs the smoke check against the version URL. Redeploying replaces the same version, so the dev rewrites never need editing, and production traffic stays on the version serving `api.sedaia-designs.org`. It requires the Google Cloud CLI to be signed in with permission to deploy to `sedaia-platform-api`.

## GitHub Actions releases

The **Deploy API** workflow runs automatically only when files under `apps/api/` change on `main`; root workspace files such as `pnpm-lock.yaml` do not affect the deployed jar and do not trigger it. Start it manually after changing the workflow itself. It can also be started manually from `main`. Before requesting the production environment, it waits up to 20 minutes for a successful **CI** push run on the exact commit and stops if CI fails or does not complete. It also checks that `main` still points to that commit before deployment. It then runs the API Nx test and build targets without cache, deploys to App Engine, and checks health, both catalog roots, latest routes, redirects, and checksums. Frontend-only pushes do not deploy the API. **Check API** remains a manual health probe.

The deploy workflow authenticates through the `web-platform` GitHub OIDC provider in Google Cloud project `sedaia-platform-api`. Its provider condition must accept both `push` and `workflow_dispatch` for `.github/workflows/api-deploy.yml` on `Sedaia-Designs/web-platform`'s `main` branch, while retaining its repository and workflow restrictions. It impersonates `github-api-deployer@sedaia-platform-api.iam.gserviceaccount.com`; no service-account key is stored in GitHub. As verified on 2026-10-15, the `Protect main` ruleset requires the CI `main` check, the GitHub `Production` environment permits only the `main` branch, and the organization Actions allowlist permits `pnpm/action-setup@v6`. CI and deployment use that action to install pnpm 12.8.1. Before deployment, the workflow records the serving App Engine traffic split. If deployment or the smoke check fails, it restores that split and leaves the workflow failed. Inspect the deployment and rollback logs after a failure; if traffic restoration itself fails, restore the recorded split with `gcloud app services set-traffic default --splits=VERSION=1` (or the recorded multi-version split) and verify the serving version.
