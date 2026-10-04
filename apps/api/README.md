# Sedaia API

Ktor API starter for Google App Engine Standard. The health endpoint is `GET /v1/health`, returning `{"status":"ok"}`.

The API began from the [Ktor Maven App Engine sample](https://github.com/ktorio/ktor-samples/tree/main/maven-google-appengine-standard), whose Apache 2.0 license is preserved in [LICENSE](LICENSE). It now uses a Gradle build and an executable Netty JAR.

## Source layout

`Application.kt` assembles the server and mounts versioned routes under `/v1`.
`routes/APIRoutes.kt` contains the current API endpoints. `lib/ConfigureServerPlugins.kt`
installs the plugin configuration in `lib/plugins/`: request logging, JSON
serialization, and structured error responses. `lib/exceptions/` defines the
error types for future API routes. The API is a standalone service and does not
serve the site's frontend.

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

To stage the App Engine Java 21 application locally:

```sh
npx nx run api:appengine-stage
```

Deployment is a separate operation from `apps/api` with `./gradlew appengineDeploy` after selecting the Google Cloud project. The App Engine descriptor is `src/main/appengine/app.yaml`.

## Manual GitHub Actions

The **Check API** workflow calls `https://api.sedaia-designs.org/v1/health` and requires an OK JSON response. The **Deploy API** workflow runs the Gradle tests and fat-JAR build, deploys to App Engine, then checks the same endpoint. Both workflows run only when started manually from the GitHub Actions tab. Run **Deploy API** from `main` after the change is pushed there.

The deploy workflow authenticates through the `web-platform` GitHub OIDC provider in Google Cloud project `sedaia-platform-api`. The provider accepts only manual runs of `.github/workflows/api-deploy.yml` on `Sedaia-Designs/web-platform`'s `main` branch. It impersonates `github-api-deployer@sedaia-platform-api.iam.gserviceaccount.com`; no service-account key is stored in GitHub.
