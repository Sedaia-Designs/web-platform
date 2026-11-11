package org.sedaiadesigns.api.lib.plugins

import io.ktor.http.HttpHeaders
import io.ktor.http.HttpMethod
import io.ktor.server.application.Application
import io.ktor.server.application.install
import io.ktor.server.plugins.cors.routing.CORS

/**
 * Installs and configures the Ktor CORS plugin for the application.
 *
 * Allows HTTPS cross-origin requests from the configured production and development
 * Sedaia Designs, Sakura Sedaia, documentation, and admin hosts. The admin origin is
 * additionally permitted to send credentials, use the `Content-Type` header, and issue
 * `DELETE` and `PUT` requests.
 *
 * Also allows HTTP requests from local development hosts on the configured service ports.
 */
fun Application.configureCrossOrigin() {
    install(CORS) {
        listOf("sedaia-designs.org", "dev.sedaia-designs.org")
            .forEach { allowHost(it, schemes = listOf("https")) }
        listOf("sakura-sedaia.com", "dev.sakura-sedaia.com")
            .forEach { allowHost(it, schemes = listOf("https")) }
        listOf("docs.sedaia-designs.org")
            .forEach { allowHost(it, schemes = listOf("https")) }
        listOf("admin.sedaia-designs.org")
            .forEach {
                allowHost(it, schemes = listOf("https"))
                allowCredentials = true
                allowHeader(HttpHeaders.ContentType)
                allowMethod(HttpMethod.Delete)
                allowMethod(HttpMethod.Put)
            }

        listOf(
            "3002", // Business
            "3003", // Portfolio
            "3004", // Admin
            "4321", // Docs (Astro default)
        )
            .flatMap { port -> listOf("localhost:$port", "127.0.0.1:$port") }
            .forEach { allowHost(it, schemes = listOf("http")) }
    }
}