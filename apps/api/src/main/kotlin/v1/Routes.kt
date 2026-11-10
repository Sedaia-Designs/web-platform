package org.sedaiadesigns.api.v1

import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import org.sedaiadesigns.api.v1.lib.ApiTags
import org.sedaiadesigns.api.v1.lib.operation
import org.sedaiadesigns.api.v1.lib.projects.BlenderDevelopmentCatalogSource
import org.sedaiadesigns.api.v1.lib.projects.RenderCatalogSource
import org.sedaiadesigns.api.v1.lib.projects.SacrCatalogSource
import org.sedaiadesigns.api.v1.response.HealthResponse
import org.sedaiadesigns.api.v1.routes.creations.creationRoutes
import org.sedaiadesigns.api.v1.routes.products.productRoutes

/** The public `/v1` route tree, mounted by `configureApi`. */
fun Route.v1Routes(
    sacrCatalog: SacrCatalogSource,
    blenderDevelopmentCatalog: BlenderDevelopmentCatalogSource,
    renderCatalog: RenderCatalogSource,
) {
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
