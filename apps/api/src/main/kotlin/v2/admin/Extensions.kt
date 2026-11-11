package org.sedaiadesigns.api.v2.admin

import io.ktor.http.HttpHeaders
import io.ktor.http.HttpMethod
import io.ktor.server.plugins.cors.routing.CORS
import io.ktor.server.routing.Route

fun Route.configureAdminOrigin() {
    install(CORS) {
        allowHost("admin.sedaia-designs.org", schemes = listOf("https"))
        listOf("localhost:3004", "127.0.0.1:3004").forEach { allowHost(it, schemes = listOf("http")) }
        allowCredentials = true
        allowHeader(HttpHeaders.ContentType)
        allowMethod(HttpMethod.Put)
        allowMethod(HttpMethod.Delete)
    }
}