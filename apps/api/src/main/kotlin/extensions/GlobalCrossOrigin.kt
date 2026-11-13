package org.sedaiadesigns.api.lib.plugins

import io.ktor.server.routing.Route
import io.ktor.server.application.install
import io.ktor.server.plugins.cors.routing.CORS

/**
 * Installs and configures the Ktor CORS plugin for the application.
 *
 * Allows HTTPS cross-origin requests from the configured production and development
 * Sedaia Designs, Sakura Sedaia, and documentation hosts. Credentialed admin requests are
 * handled by the route-scoped CORS configuration in `v2/admin`.
 *
 * Also allows HTTP requests from local development hosts on the configured service ports.
 */
fun Route.configureCrossOrigin() {
    install(CORS) {
        listOf("sedaia-designs.org", "dev.sedaia-designs.org")
            .forEach { allowHost(it, schemes = listOf("https")) }
        listOf("sakura-sedaia.com", "dev.sakura-sedaia.com")
            .forEach { allowHost(it, schemes = listOf("https")) }
        listOf("docs.sedaia-designs.org")
            .forEach { allowHost(it, schemes = listOf("https")) }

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