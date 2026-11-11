package org.sedaiadesigns.api

import io.ktor.server.application.Application
import io.ktor.server.routing.route
import io.ktor.server.routing.routing
import org.sedaiadesigns.api.lib.configureServerPlugins
import org.sedaiadesigns.api.lib.plugins.configureCrossOrigin
import org.sedaiadesigns.api.v1.lib.projects.BlenderDevelopmentCatalog
import org.sedaiadesigns.api.v1.lib.projects.BlenderDevelopmentCatalogSource
import org.sedaiadesigns.api.v1.lib.projects.RenderCatalog
import org.sedaiadesigns.api.v1.lib.projects.RenderCatalogSource
import org.sedaiadesigns.api.v1.lib.projects.SacrCatalog
import org.sedaiadesigns.api.v1.lib.projects.SacrCatalogSource
import org.sedaiadesigns.api.v1.v1Routes
import org.sedaiadesigns.api.v2.v2routes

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
        configureCrossOrigin()
        
        route("/v1") {
            v1Routes(sacrCatalog, blenderDevelopmentCatalog, renderCatalog)
        }
        route("/v2") {
            // HANDWRITTEN API ONLY, NO LLM ASSISTANCE
            v2routes()
        }
    }
}
