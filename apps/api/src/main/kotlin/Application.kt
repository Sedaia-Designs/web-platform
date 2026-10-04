package org.sedaiadesigns.api

import io.ktor.server.application.Application
import io.ktor.server.routing.route
import io.ktor.server.routing.routing
import org.sedaiadesigns.api.lib.configureServerPlugins
import org.sedaiadesigns.api.routes.apiRoutes

fun Application.module() {
    configureServerPlugins()

    routing {
        route("/v1") {
            apiRoutes()
        }
    }
}
