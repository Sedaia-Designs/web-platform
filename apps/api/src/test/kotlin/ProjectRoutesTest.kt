package org.sedaiadesigns.api

import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.server.routing.route
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import org.sedaiadesigns.api.lib.configureServerPlugins
import org.sedaiadesigns.api.lib.projects.SacrArtifact
import org.sedaiadesigns.api.lib.projects.SacrCatalog
import org.sedaiadesigns.api.lib.projects.SacrCatalogSource
import org.sedaiadesigns.api.routes.products.characterRigRoutes
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals

class ProjectRoutesTest {
    private val catalog = object : SacrCatalogSource {
        override suspend fun downloadCatalog(): JsonObject = Json.parseToJsonElement(
            """{"name":"Sakura Character Rig","software":"Blender","branches":{"release":{"description":"Stable releases","versions":[{"version":"R7.4.1","builds":[{"buildKey":"Standard","label":"Standard"},{"buildKey":"Lite","label":"Lite"}]},{"version":"R6.0.0","builds":[]}]}}}""",
        ) as JsonObject

        override suspend fun artifact(branch: String, version: String, build: String): SacrArtifact? =
            if (branch == "release" && version == "R7.4.1" && build in listOf("Lite", "Standard")) {
                SacrArtifact("blender/sakura-character-rig/release/R7/7.4.1/SACR.R7.4.1-$build.zip", "abc123")
            } else null

        override fun downloadUrl(path: String): String = SacrCatalog().downloadUrl(path)
    }

    @Test
    fun catalogRoutesListVersionsResolveBuildsAndReturnErrors() = testApplication {
        application {
            configureServerPlugins()
            routing { route("/v1/project") { characterRigRoutes(catalog) } }
        }

        val base = "/v1/project/sakura-character-rig"
        assertContains(client.get(base).bodyAsText(), "Sakura Character Rig")
        assertEquals("[\"R7.4.1\",\"R6.0.0\"]", client.get("$base/release").bodyAsText())
        assertContains(client.get("$base/release/latest").bodyAsText(), "\"version\":\"R7.4.1\"")
        assertContains(client.get("$base/release/R7").bodyAsText(), "R7.4.1")
        assertContains(client.get("$base/release/R7/4.1").bodyAsText(), "Lite")
        assertContains(client.get("$base/release/R7/7.4.1").bodyAsText(), "Lite")

        val noRedirectClient = createClient { followRedirects = false }
        val download = noRedirectClient.get("$base/release/R7/4.1/Lite")
        assertEquals(HttpStatusCode.Found, download.status)
        assertEquals(
            "https://assets.sedaia-designs.org/downloads/blender/sakura-character-rig/release/R7/7.4.1/SACR.R7.4.1-Lite.zip",
            download.headers[HttpHeaders.Location],
        )
        val standardDownload = noRedirectClient.get("$base/release/R7/7.4.1/Standard")
        assertEquals(HttpStatusCode.Found, standardDownload.status)
        assertEquals(
            "https://assets.sedaia-designs.org/downloads/blender/sakura-character-rig/release/R7/7.4.1/SACR.R7.4.1-Standard.zip",
            standardDownload.headers[HttpHeaders.Location],
        )
        assertEquals("abc123", client.get("$base/release/R7/4.1/Lite/sha").bodyAsText())
        assertEquals(HttpStatusCode.NotFound, client.get("$base/release/R7/4.1/Missing").status)
        assertEquals(HttpStatusCode.BadRequest, client.get("$base/unknown").status)
    }
}
