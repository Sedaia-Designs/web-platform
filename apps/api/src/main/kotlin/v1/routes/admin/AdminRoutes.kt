package org.sedaiadesigns.api.v1.routes.admin

import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.get

/**
 * Configures the admin-related routes for the application.
 *
 * This function defines the routing logic specific to administrative endpoints,
 * such as handling requests to paths reserved for admin functionalities.
 *
 * Currently, it includes a placeholder route for "/admin" which responds with
 * a not implemented message.
 *
 * For future development, this must pass through 2 authentication layers. A Passkey and
 */
fun Route.adminRoutes() {
    get("/admin") {
        call.respond("Route not implemented")
    }
}