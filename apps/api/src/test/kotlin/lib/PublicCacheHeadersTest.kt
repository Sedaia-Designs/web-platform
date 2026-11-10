package org.sedaiadesigns.api.lib

import io.ktor.client.request.get
import io.ktor.client.request.post
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.install
import io.ktor.server.response.respond
import io.ktor.server.response.respondRedirect
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.route
import io.ktor.server.routing.routing
import io.ktor.server.testing.ApplicationTestBuilder
import io.ktor.server.testing.testApplication
import org.sedaiadesigns.api.configureApi
import org.sedaiadesigns.api.lib.exceptions.ResourceNotFoundException
import org.sedaiadesigns.api.lib.plugins.CDN_CACHE_CONTROL
import org.sedaiadesigns.api.lib.plugins.PublicCacheHeaders
import org.sedaiadesigns.api.v1.lib.projects.BlenderDevelopmentArtifact
import org.sedaiadesigns.api.v1.lib.projects.BlenderDevelopmentCatalogSource
import org.sedaiadesigns.api.v1.lib.projects.RenderCatalogEntry
import org.sedaiadesigns.api.v1.lib.projects.RenderCatalogSource
import org.sedaiadesigns.api.v1.lib.projects.SacrArtifact
import org.sedaiadesigns.api.v1.lib.projects.SacrCatalogResponse
import org.sedaiadesigns.api.v1.lib.projects.SacrCatalogSource
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class PublicCacheHeadersTest {
    private val browser = "public, max-age=60"
    private val cdn = "public, max-age=300, stale-while-revalidate=86400"

    private fun ApplicationTestBuilder.cachedRoutes() {
        application {
            configureServerPlugins()
            routing {
                route("/cached") {
                    install(PublicCacheHeaders)
                    get("/ok") { call.respond("ok") }
                    get("/redirect") { call.respondRedirect("https://assets.sedaia-designs.org/file.zip") }
                    get("/missing") { throw ResourceNotFoundException("Version not found") }
                    post("/write") { call.respond("written") }
                }
                get("/uncached") { call.respond("ok") }
            }
        }
    }

    @Test
    fun successfulGetsAreCacheableByBrowsersAndTheCdn() = testApplication {
        cachedRoutes()

        val response = client.get("/cached/ok")

        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals(browser, response.headers[HttpHeaders.CacheControl])
        assertEquals(cdn, response.headers[CDN_CACHE_CONTROL])
    }

    @Test
    fun redirectsAreCached() = testApplication {
        cachedRoutes()
        val noRedirects = createClient { followRedirects = false }

        val response = noRedirects.get("/cached/redirect")

        assertEquals(HttpStatusCode.Found, response.status)
        assertEquals(cdn, response.headers[CDN_CACHE_CONTROL])
    }

    @Test
    fun errorsWrittenByStatusPagesAreNotCached() = testApplication {
        cachedRoutes()

        val response = client.get("/cached/missing")

        assertEquals(HttpStatusCode.NotFound, response.status)
        assertNull(response.headers[HttpHeaders.CacheControl])
        assertNull(response.headers[CDN_CACHE_CONTROL])
    }

    @Test
    fun nonGetRequestsAndRoutesWithoutThePluginAreNotCached() = testApplication {
        cachedRoutes()

        assertNull(client.post("/cached/write").headers[CDN_CACHE_CONTROL])
        assertNull(client.get("/uncached").headers[CDN_CACHE_CONTROL])
    }

    @Test
    fun v1CachesCatalogsButNeverHealth() = testApplication {
        application {
            configureApi(
                sacrCatalog = object : SacrCatalogSource {
                    override suspend fun downloadCatalog() =
                        SacrCatalogResponse(name = "Sakura Character Rig", software = "Blender", branches = emptyMap())
                    override suspend fun artifact(branch: String, version: String, build: String): SacrArtifact? = null
                    override fun downloadUrl(path: String) = path
                },
                blenderDevelopmentCatalog = object : BlenderDevelopmentCatalogSource {
                    override suspend fun artifacts(): List<BlenderDevelopmentArtifact> = emptyList()
                    override fun downloadUrl(path: String) = path
                },
                renderCatalog = object : RenderCatalogSource {
                    override suspend fun renders(): List<RenderCatalogEntry> = emptyList()
                },
            )
        }

        for (path in listOf(
            "/v1/products/sakura-character-rig",
            "/v1/products/blender-development",
            "/v1/creations/renders",
            "/v1/openapi.json",
        )) {
            assertEquals(cdn, client.get(path).headers[CDN_CACHE_CONTROL], path)
        }
        assertNull(client.get("/v1/health").headers[CDN_CACHE_CONTROL])
        assertNull(client.get("/v1/health").headers[HttpHeaders.CacheControl])
    }
}
