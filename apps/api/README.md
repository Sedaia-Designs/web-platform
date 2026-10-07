# Sedaia API

Ktor API starter for Google App Engine Standard. The health endpoint is `GET /v1/health`, returning `{"status":"ok"}`.

The API began from the [Ktor Maven App Engine sample](https://github.com/ktorio/ktor-samples/tree/main/maven-google-appengine-standard), whose Apache 2.0 license is preserved in [LICENSE](LICENSE). It now uses a Gradle build and an executable Netty JAR.

## Source layout

`Application.kt` assembles the server and mounts versioned routes under `/v1`.
`routes/projects/Routes.kt` mounts the project catalogs. Each catalog has its own
route file, with database access in `lib/projects/` and shared connection setup in
`lib/ProjectRoutesShared.kt`. `lib/ConfigureServerPlugins.kt`
installs CORS and the plugin configuration in `lib/plugins/`: request logging, JSON
serialization, and structured error responses. `lib/exceptions/` defines the
error types for API routes. The API is a standalone service and does not
serve the site's frontend.

The API permits browser requests from the business and portfolio sites at
`https://sedaia-designs.org` and `https://sakura-sedaia.com`, their `dev`
subdomains, and the local Vite servers on ports 3000 and 3001. Other origins
are rejected. Update the allowlist in `lib/ConfigureServerPlugins.kt` when a
frontend moves to a different origin.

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
`label` may differ from that key. Existing databases need
`database/011_sacr_catalog_build_key.sql` applied to expose it.
Apply `database/012_sacr_build_order.sql` to order builds as Pack, Standard,
Lite, then any others.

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

## Manual GitHub Actions

The **Check API** workflow calls `https://api.sedaia-designs.org/v1/health` and requires an OK JSON response. The **Deploy API** workflow runs the Gradle tests and fat-JAR build, deploys to App Engine, then checks the same endpoint. Both workflows run only when started manually from the GitHub Actions tab. Run **Deploy API** from `main` after the change is pushed there.

The deploy workflow authenticates through the `web-platform` GitHub OIDC provider in Google Cloud project `sedaia-platform-api`. The provider accepts only manual runs of `.github/workflows/api-deploy.yml` on `Sedaia-Designs/web-platform`'s `main` branch. It impersonates `github-api-deployer@sedaia-platform-api.iam.gserviceaccount.com`; no service-account key is stored in GitHub.
