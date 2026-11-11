package org.sedaiadesigns.api.v2

import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import org.sedaiadesigns.api.v1.lib.ApiTags
import org.sedaiadesigns.api.v1.lib.operation
import org.sedaiadesigns.api.v2.admin.adminRoutes
import org.sedaiadesigns.api.v2.response.HealthResponseV2

fun Route.v2routes(

) {
    get("/health") {
        call.respond(HealthResponseV2("ok"))
    }.operation(id="v2-health", ApiTags.HEALTH)

    adminRoutes()
}