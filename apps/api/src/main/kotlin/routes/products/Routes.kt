package org.sedaiadesigns.api.routes.products

import io.ktor.server.routing.Route
import io.ktor.server.routing.route

fun Route.productRoutes() {
    route("/products") {
        characterRigRoutes()
        blenderDevelopmentRoutes()
    }
}
