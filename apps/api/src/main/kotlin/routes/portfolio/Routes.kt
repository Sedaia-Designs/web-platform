package org.sedaiadesigns.api.routes.portfolio

import io.ktor.http.ContentType
import io.ktor.server.response.respondText
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.route
import org.sedaiadesigns.api.lib.projects.RenderCatalog
import org.sedaiadesigns.api.lib.projects.RenderCatalogSource

/**
 * Registers the portfolio routes under `/portfolio`.
 *
 * `GET /renders` returns the render catalog as JSON. The application mounts these
 * routes under `/v1`, making the public path `/v1/portfolio/renders`.
 *
 * @param catalog source of the render catalog; defaults to the database-backed source.
 */
fun Route.portfolioRoutes(catalog: RenderCatalogSource = RenderCatalog()) {
    route("/portfolio") {
        get("/renders") {
            // The catalog source supplies JSON text, so return it with the JSON content type.
            call.respondText(catalog.renders(), ContentType.Application.Json)
        }
    }
}
