package org.sedaiadesigns.api.v1

import org.sedaiadesigns.api.configureApi

import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.server.testing.testApplication
import org.sedaiadesigns.api.v1.lib.projects.SacrArtifact
import org.sedaiadesigns.api.v1.lib.projects.SacrBranch
import org.sedaiadesigns.api.v1.lib.projects.SacrBuild
import org.sedaiadesigns.api.v1.lib.projects.SacrCatalog
import org.sedaiadesigns.api.v1.lib.projects.SacrCatalogResponse
import org.sedaiadesigns.api.v1.lib.projects.SacrCatalogSource
import org.sedaiadesigns.api.v1.lib.projects.SacrRelease
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals

class ProjectRoutesTest {
    private val catalog = object : SacrCatalogSource {
        private fun build(key: String) = SacrBuild(
            buildKey = key,
            label = key,
            fileName = "SACR.R7.4.1-$key.zip",
            path = "blender/sakura-character-rig/release/R7/7.4.1/SACR.R7.4.1-$key.zip",
            sizeBytes = 1024,
            sha256 = "abc123",
        )

        override suspend fun downloadCatalog() = SacrCatalogResponse(
            name = "Sakura Character Rig",
            software = "Blender",
            branches = mapOf(
                "release" to SacrBranch(
                    description = "Stable releases",
                    versions = listOf(
                        SacrRelease(version = "R7.4.1", builds = listOf(build("Standard"), build("Lite"))),
                        SacrRelease(version = "R6.0.0"),
                    ),
                ),
            ),
        )

        override suspend fun artifact(branch: String, version: String, build: String): SacrArtifact? =
            if (branch == "release" && version == "R7.4.1" && build in listOf("Lite", "Standard")) {
                SacrArtifact("blender/sakura-character-rig/release/R7/7.4.1/SACR.R7.4.1-$build.zip", "abc123")
            } else null

        override fun downloadUrl(path: String): String = SacrCatalog().downloadUrl(path)
    }

    @Test
    fun catalogRoutesListVersionsResolveBuildsAndReturnErrors() = testApplication {
        application { configureApi(sacrCatalog = catalog) }

        val base = "/v1/products/sakura-character-rig"
        assertContains(client.get(base).bodyAsText(), "Sakura Character Rig")
        assertEquals("[\"R7.4.1\",\"R6.0.0\"]", client.get("$base/release").bodyAsText())
        val latest = client.get("$base/release/latest").bodyAsText()
        assertContains(latest, "\"version\":\"R7.4.1\"")
        // Absent database values stay explicit nulls, matching the frontend's `string | null` fields.
        assertContains(latest, "\"date\":null")
        assertContains(latest, "\"notes\":null")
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
