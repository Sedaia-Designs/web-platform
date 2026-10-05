package org.sedaiadesigns.api.routes.projects

import io.ktor.server.routing.Route
import io.ktor.server.routing.route

fun Route.projectRoutes() {
    route("/project") {
        characterRigRoutes()
        blenderDevelopmentRoutes()
    }
}
