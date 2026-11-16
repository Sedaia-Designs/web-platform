package org.sedaiadesigns.api.v2.admin

import io.ktor.http.HttpHeaders
import io.ktor.http.HttpMethod
import io.ktor.server.application.install
import io.ktor.server.plugins.cors.routing.CORS
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.route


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
    route("/admin") {
        configureAdminOrigin()

        get("/") {
            call.respond("Not Implemented")
        }

        get("/auth") {
            call.respond("Authentication Requested")
        }

        get("/session") {
            call.respond("Session Validated")
        }

    }
}