package org.sedaiadesigns.api.lib

import io.ktor.http.HttpHeaders
import io.ktor.http.HttpMethod
import io.ktor.server.application.Application
import io.ktor.server.application.install
import io.ktor.server.plugins.cors.routing.CORS
import org.sedaiadesigns.api.lib.plugins.configureMonitoring
import org.sedaiadesigns.api.lib.plugins.configureSerialization
import org.sedaiadesigns.api.lib.plugins.configureStatusPages

fun Application.configureServerPlugins() {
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
    configureStatusPages()
    configureSerialization()
    configureMonitoring()
}
