package org.sedaiadesigns.api

import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.server.routing.route
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.sedaiadesigns.api.lib.configureServerPlugins
import org.sedaiadesigns.api.lib.projects.BlenderDevelopmentArtifact
import org.sedaiadesigns.api.lib.projects.BlenderDevelopmentCatalog
import org.sedaiadesigns.api.lib.projects.BlenderDevelopmentCatalogSource
import org.sedaiadesigns.api.routes.products.blenderDevelopmentRoutes
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals

class BlenderDevelopmentRoutesTest {
    private val fileName = "BlenderPythonDevelopment-0.1.0-SNAPSHOT.zip"
    private val artifact = BlenderDevelopmentArtifact(
        version = "0.1.0-SNAPSHOT",
        fileName = fileName,
        path = "jetbrains/blender-pycharm/canary/C0/$fileName",
        date = null,
        size = "3.18 MB",
        sizeBytes = 3617149,
        sha256 = "a".repeat(64),
        notes = null,
        license = "GNU/GPL V3",
        branch = "canary",
        major = "C0",
    )
    private val newerArtifact = artifact.copy(
        version = "0.10.0-SNAPSHOT",
        fileName = "BlenderPythonDevelopment-0.10.0-SNAPSHOT.zip",
        path = "jetbrains/blender-pycharm/canary/C0/BlenderPythonDevelopment-0.10.0-SNAPSHOT.zip",
        sizeBytes = 3184574,
    )
    private val latestBeta = artifact.copy(
        version = "1.0.0-beta.3",
        fileName = "BlenderPythonDevelopment-1.0.0-beta.3.zip",
        path = "jetbrains/blender-pycharm/beta/B1/BlenderPythonDevelopment-1.0.0-beta.3.zip",
        branch = "beta",
        major = "B1",
    )
    private val catalog = object : BlenderDevelopmentCatalogSource {
        override suspend fun artifacts(): List<BlenderDevelopmentArtifact> = listOf(artifact, newerArtifact, latestBeta)
        override fun downloadUrl(path: String): String = BlenderDevelopmentCatalog().downloadUrl(path)
    }

    @Test
    fun routesExposeMajorsArtifactsAndDownload() = testApplication {
        application {
            configureServerPlugins()
            routing { route("/v1/project") { blenderDevelopmentRoutes(catalog) } }
        }

        val base = "/v1/project/blender-development"
        assertContains(client.get(base).bodyAsText(), "Blender Development")
        assertEquals("[\"0.1.0-SNAPSHOT\",\"0.10.0-SNAPSHOT\"]", client.get("$base/canary").bodyAsText())
        assertContains(client.get("$base/canary/latest").bodyAsText(), "0.10.0-SNAPSHOT")
        assertContains(client.get("$base/canary/C0").bodyAsText(), fileName)
        assertContains(client.get("$base/canary/C0/0.1.0-SNAPSHOT").bodyAsText(), fileName)

        val noRedirectClient = createClient { followRedirects = false }
        val download = noRedirectClient.get("$base/canary/C0/0.1.0-SNAPSHOT/$fileName")
        assertEquals(HttpStatusCode.Found, download.status)
        assertEquals("https://assets.sedaia-designs.org/downloads/${artifact.path}", download.headers[HttpHeaders.Location])
        assertContains(client.get("$base/beta/latest").bodyAsText(), "1.0.0-beta.3")
        val betaDownload = noRedirectClient.get("$base/beta/B1/1.0.0-beta.3/${latestBeta.fileName}")
        assertEquals(HttpStatusCode.Found, betaDownload.status)
        assertEquals(
            "https://assets.sedaia-designs.org/downloads/jetbrains/blender-pycharm/beta/B1/BlenderPythonDevelopment-1.0.0-beta.3.zip",
            betaDownload.headers[HttpHeaders.Location],
        )
        assertEquals(latestBeta.sha256, client.get("$base/beta/B1/1.0.0-beta.3/${latestBeta.fileName}/sha").bodyAsText())
        assertEquals(HttpStatusCode.NotFound, client.get("$base/canary/C0/0.1.0-SNAPSHOT/missing.zip").status)
        assertEquals(HttpStatusCode.NotFound, client.get("$base/canary/C0/0.2.0-SNAPSHOT").status)
        assertEquals(HttpStatusCode.BadRequest, client.get("$base/canary/B1").status)
    }
}
