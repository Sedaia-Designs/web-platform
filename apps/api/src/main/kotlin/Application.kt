package org.sedaiadesigns.api

import io.ktor.server.application.Application
import io.ktor.server.plugins.contentnegotiation.ContentNegotiation
import io.ktor.server.response.respond
import io.ktor.server.routing.get
import io.ktor.server.routing.routing
import io.ktor.serialization.kotlinx.json.json
import io.ktor.server.application.install
import kotlinx.serialization.Serializable

@Serializable
data class HealthResponse(val status: String)

fun Application.module() {
    install(ContentNegotiation) {
        json()
    }

    routing {
        get("/v1/health") {
            call.respond(HealthResponse("ok"))
        }
    }
}
