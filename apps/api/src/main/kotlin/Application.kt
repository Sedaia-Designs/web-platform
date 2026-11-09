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
import org.sedaiadesigns.api.routes.openApiRoute
import org.sedaiadesigns.api.routes.portfolio.creationRoutes
import org.sedaiadesigns.api.routes.products.productRoutes
import org.sedaiadesigns.api.lib.ApiTags
import org.sedaiadesigns.api.lib.operation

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
            /**
             * Check that the API is running.
             *
             * Response: 200 The API is accepting requests.
             */
            get("/health") {
                call.respond(HealthResponse("ok"))
            }.operation("get-health", ApiTags.HEALTH)

            productRoutes(sacrCatalog, blenderDevelopmentCatalog)
            creationRoutes(renderCatalog)
            openApiRoute()
        }
    }
}
