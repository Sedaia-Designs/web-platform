package org.sedaiadesigns.api

import io.ktor.server.application.Application
import io.ktor.server.response.respond
import io.ktor.server.routing.get
import io.ktor.server.routing.route
import io.ktor.server.routing.routing
import org.sedaiadesigns.api.lib.configureServerPlugins
import org.sedaiadesigns.api.response.HealthResponse
import org.sedaiadesigns.api.routes.portfolio.creationRoutes
import org.sedaiadesigns.api.routes.products.productRoutes

fun Application.module() {
    configureServerPlugins()

    routing {
        route("/v1") {
            get("/health") {
                call.respond(HealthResponse("ok"))
            }

            productRoutes()
            creationRoutes()
        }
    }
}
