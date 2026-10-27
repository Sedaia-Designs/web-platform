package org.sedaiadesigns.api.routes.products

import io.ktor.server.routing.Route
import io.ktor.server.routing.route
import org.sedaiadesigns.api.lib.projects.BlenderDevelopmentCatalog
import org.sedaiadesigns.api.lib.projects.BlenderDevelopmentCatalogSource
import org.sedaiadesigns.api.lib.projects.SacrCatalog
import org.sedaiadesigns.api.lib.projects.SacrCatalogSource

fun Route.productRoutes(
    sacrCatalog: SacrCatalogSource = SacrCatalog(),
    blenderDevelopmentCatalog: BlenderDevelopmentCatalogSource = BlenderDevelopmentCatalog(),
) {
    route("/products") {
        characterRigRoutes(sacrCatalog)
        blenderDevelopmentRoutes(blenderDevelopmentCatalog)
    }
}
