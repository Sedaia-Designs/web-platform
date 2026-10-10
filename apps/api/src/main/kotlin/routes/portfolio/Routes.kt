package org.sedaiadesigns.api.routes.portfolio

import io.ktor.http.ContentType
import io.ktor.server.response.respondText
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.route
import org.sedaiadesigns.api.lib.projects.RenderCatalog
import org.sedaiadesigns.api.lib.projects.RenderCatalogSource

fun Route.portfolioRoutes(catalog: RenderCatalogSource = RenderCatalog()) {
    route("/portfolio") {
        get("/renders") {
            call.respondText(catalog.renders(), ContentType.Application.Json)
        }
    }
}
