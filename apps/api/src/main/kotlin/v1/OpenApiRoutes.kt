package org.sedaiadesigns.api.v1

import io.ktor.server.application.install
import io.ktor.server.response.respondText
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.openapi.OpenApiDocSource
import io.ktor.server.routing.openapi.hide
import io.ktor.openapi.OpenApiDoc
import io.ktor.openapi.OpenApiInfo
import io.ktor.openapi.Server
import io.ktor.openapi.Tag
import io.ktor.utils.io.ExperimentalKtorApi
import org.sedaiadesigns.api.lib.plugins.PublicCacheHeaders
import org.sedaiadesigns.api.v1.lib.ApiTags

/**
 * Base document that the routing tree's operations and schemas are merged into. Its
 * description, servers and tag descriptions are rendered on the documentation app's API
 * reference pages, so keep them accurate for API consumers.
 */
private val baseDocument = OpenApiDoc(
    info = OpenApiInfo(
        title = "Sedaia API",
        version = "1.0.0",
        description = """
            Public, read-only catalogs for Sedaia Designs products and creations. No authentication is required.

            Every path is versioned under `/v1`. Catalog data is cached by the API for up to five minutes.
            Successful catalog, download and document responses also send `Cache-Control: public, max-age=60`
            and a `CDN-Cache-Control` that lets the CDN reuse them for five minutes and serve them stale for up
            to a day while it refreshes them, so a newly published release can take about ten minutes to appear.
            `/v1/health` and error responses are never cached.

            Download routes answer `302 Found` with a `Location` on `assets.sedaia-designs.org`; the
            matching `/sha` routes return the archive's SHA-256 checksum as plain text.

            Errors use one JSON shape, `ErrorResponse`, whose `code` is one of `invalid_request` (400),
            `not_found` (404), `internal_error` (500), `not_implemented` (501) or `upstream_error` (502).

            Browsers may call the API cross-origin only from Sedaia sites (`sedaia-designs.org`,
            `sakura-sedaia.com` and their `dev.` subdomains) and local development on ports 3000 and 3001.
        """.trimIndent(),
    ),
    servers = listOf(Server(url = "https://api.sedaia-designs.org", description = "Production")),
    tags = listOf(
        Tag(ApiTags.HEALTH, "Service status."),
        Tag(
            ApiTags.SACR,
            "Releases and downloads of the Sakura Character Rig (SACR) on the `release`, `beta` and `canary` branches.",
        ),
        Tag(
            ApiTags.BLENDER_DEV,
            "Releases and downloads of the Blender Development (Blender Dev) PyCharm plugin on the `beta` and `canary` branches.",
        ),
        Tag(ApiTags.CREATIONS, "Published renders, with the location of each image on the asset CDN."),
    ),
)

/**
 * Serves the OpenAPI 3.1 document at `openapi.json` relative to the enclosing route.
 *
 * The Ktor compiler plugin (enabled in `build.gradle.kts`) records each route's path,
 * parameters, typed responses and KDoc annotations at compile time; this route assembles
 * them into one document. The routing tree is fixed after startup, so the document is
 * built on the first request and reused, and the CDN may cache it like the catalogs.
 * The route hides itself from the document.
 */
@OptIn(ExperimentalKtorApi::class)
fun Route.openApiRoute() {
    var cachedDocument: OpenApiDocSource.Text? = null
    get("/openapi.json") {
        val document = cachedDocument ?: OpenApiDocSource.Routing()
            .read(call.application, baseDocument)
            .also { cachedDocument = it }
        call.respondText(document.content, document.contentType)
    }.apply { install(PublicCacheHeaders) }.hide()
}
