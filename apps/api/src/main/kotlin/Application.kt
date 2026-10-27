package org.sedaiadesigns.api

import io.ktor.server.application.Application
import io.ktor.server.response.respond
import io.ktor.server.routing.get
import io.ktor.server.routing.route
import io.ktor.server.routing.routing
import org.sedaiadesigns.api.lib.configureServerPlugins
import org.sedaiadesigns.api.lib.projects.BlenderDevelopmentCatalog
import org.sedaiadesigns.api.lib.projects.BlenderDevelopmentCatalogSource
import org.sedaiadesigns.api.lib.projects.RenderCatalog
import org.sedaiadesigns.api.lib.projects.RenderCatalogSource
import org.sedaiadesigns.api.lib.projects.SacrCatalog
import org.sedaiadesigns.api.lib.projects.SacrCatalogSource
import org.sedaiadesigns.api.response.HealthResponse
import org.sedaiadesigns.api.routes.portfolio.creationRoutes
import org.sedaiadesigns.api.routes.products.productRoutes

fun Application.module() {
    configureApi()
}

/**
 * Installs the server plugins and the public `/v1` route tree.
 *
 * The catalog sources default to the database-backed implementations; tests pass
 * fakes to exercise the real route wiring without a database.
 */
fun Application.configureApi(
    sacrCatalog: SacrCatalogSource = SacrCatalog(),
    blenderDevelopmentCatalog: BlenderDevelopmentCatalogSource = BlenderDevelopmentCatalog(),
    renderCatalog: RenderCatalogSource = RenderCatalog(),
) {
    configureServerPlugins()

    routing {
        route("/v1") {
            get("/health") {
                call.respond(HealthResponse("ok"))
            }

            productRoutes(sacrCatalog, blenderDevelopmentCatalog)
            creationRoutes(renderCatalog)
        }
    }
}
