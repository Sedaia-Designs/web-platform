package org.sedaiadesigns.api.v1.routes.products

import io.ktor.server.application.install
import io.ktor.server.routing.Route
import io.ktor.server.routing.route
import org.sedaiadesigns.api.lib.plugins.PublicCacheHeaders
import org.sedaiadesigns.api.v1.lib.projects.BlenderDevelopmentCatalog
import org.sedaiadesigns.api.v1.lib.projects.BlenderDevelopmentCatalogSource
import org.sedaiadesigns.api.v1.lib.projects.SacrCatalog
import org.sedaiadesigns.api.v1.lib.projects.SacrCatalogSource

fun Route.productRoutes(
    sacrCatalog: SacrCatalogSource = SacrCatalog(),
    blenderDevelopmentCatalog: BlenderDevelopmentCatalogSource = BlenderDevelopmentCatalog(),
) {
    route("/products") {
        install(PublicCacheHeaders)
        characterRigRoutes(sacrCatalog)
        blenderDevelopmentRoutes(blenderDevelopmentCatalog)
    }
}
