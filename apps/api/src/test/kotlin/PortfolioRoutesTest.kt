package org.sedaiadesigns.api

import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.http.HttpStatusCode
import io.ktor.server.routing.route
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.sedaiadesigns.api.lib.configureServerPlugins
import org.sedaiadesigns.api.lib.projects.RenderCatalogSource
import org.sedaiadesigns.api.routes.portfolio.portfolioRoutes
import kotlin.test.Test
import kotlin.test.assertEquals

class PortfolioRoutesTest {
    @Test
    fun rendersRouteReturnsCatalog() = testApplication {
        val renders = """[{"slug":"sakura","imagePath":"/2020/renders/sakura/sakura.avif"}]"""
        application {
            configureServerPlugins()
            routing { route("/v1") { portfolioRoutes(object : RenderCatalogSource {
                override fun renders(): String = renders
            }) } }
        }

        val response = client.get("/v1/portfolio/renders")
        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals(renders, response.bodyAsText())
    }
}
