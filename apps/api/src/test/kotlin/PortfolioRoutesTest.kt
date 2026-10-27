package org.sedaiadesigns.api

import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.http.HttpStatusCode
import io.ktor.server.routing.route
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.sedaiadesigns.api.lib.configureServerPlugins
import org.sedaiadesigns.api.lib.projects.RenderCatalogSource
import org.sedaiadesigns.api.routes.portfolio.creationRoutes
import kotlin.test.Test
import kotlin.test.assertEquals

class PortfolioRoutesTest {
    @Test
    fun rendersRouteReturnsCatalog() = testApplication {
        val renders = """[{"slug":"sakura","imagePath":"/2020/renders/sakura/sakura.avif"}]"""
        application {
            configureServerPlugins()
            routing { route("/v1") { creationRoutes(object : RenderCatalogSource {
                override suspend fun renders(): String = renders
            }) } }
        }

        val response = client.get("/v1/creations/renders")
        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals(renders, response.bodyAsText())
    }

    @Test
    fun latestRendersAreLimitedAndSortedByPublishDate() = testApplication {
        val renders = """[{"slug":"old","publishDate":"2020-01-01"},{"slug":"new","publishDate":"2024-01-01"},{"slug":"middle","publishDate":"2022-01-01"}]"""
        application {
            configureServerPlugins()
            routing { route("/v1") { creationRoutes(object : RenderCatalogSource {
                override suspend fun renders(): String = renders
            }) } }
        }

        val response = client.get("/v1/creations/renders/latest/2")
        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals("""[{"slug":"new","publishDate":"2024-01-01"},{"slug":"middle","publishDate":"2022-01-01"}]""", response.bodyAsText())
        assertEquals(HttpStatusCode.BadRequest, client.get("/v1/creations/renders/latest/-1").status)
        assertEquals(HttpStatusCode.BadRequest, client.get("/v1/creations/renders/latest/nope").status)
    }
}
