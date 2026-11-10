package org.sedaiadesigns.api.v1.routes.creations

import io.ktor.server.application.install
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.route
import org.sedaiadesigns.api.lib.exceptions.InvalidRequestException
import org.sedaiadesigns.api.lib.plugins.PublicCacheHeaders
import org.sedaiadesigns.api.v1.lib.projects.RenderCatalog
import org.sedaiadesigns.api.v1.lib.projects.RenderCatalogSource
import org.sedaiadesigns.api.v1.lib.ApiTags
import org.sedaiadesigns.api.v1.lib.operation

/**
 * Registers the creation routes under `/creations`, mounted by the application at
 * `/v1/creations`.
 *
 * The KDoc on each route is read by the Ktor OpenAPI compiler plugin and becomes the
 * operation's summary, tag, parameters and responses in `/v1/openapi.json`.
 *
 * @param catalog source of the render catalog; defaults to the database-backed source.
 */
fun Route.creationRoutes(catalog: RenderCatalogSource = RenderCatalog()) {
    route("/creations") {
        install(PublicCacheHeaders)
        /**
         * List every published render, newest first.
         *
         * Response: 200 Every render, newest publish date first.
         */
        get("/renders") {
            call.respond(catalog.renders())
        }.operation("list-renders", ApiTags.CREATIONS)

        /**
         * List the newest renders.
         *
         * Path: n [Int] Maximum number of renders to return; zero or greater.
         *
         * Response: 200 Up to n renders, newest publish date first.
         * Response: 400 [org.sedaiadesigns.api.lib.exceptions.ErrorResponse] The n parameter is not a nonnegative integer.
         */
        get("/renders/latest/{n}") {
            val n = call.parameters["n"]?.toIntOrNull()?.takeIf { it >= 0 }
                ?: throw InvalidRequestException("n must be a nonnegative integer")
            call.respond(catalog.renders().sortedByDescending { it.publishDate }.take(n))
        }.operation("list-latest-renders", ApiTags.CREATIONS)
    }
}
