package org.sedaiadesigns.api.lib

import io.ktor.server.application.Application
import io.ktor.server.application.install
import io.ktor.server.plugins.cors.routing.CORS
import org.sedaiadesigns.api.lib.plugins.configureMonitoring
import org.sedaiadesigns.api.lib.plugins.configureSerialization
import org.sedaiadesigns.api.lib.plugins.configureStatusPages

fun Application.configureServerPlugins() {
    install(CORS) {
        listOf("sedaia-designs.org", "dev.sedaia-designs.org", "sakura-sedaia.com", "dev.sakura-sedaia.com")
            .forEach { allowHost(it, schemes = listOf("https")) }
        listOf("localhost:3000", "localhost:3001", "127.0.0.1:3000", "127.0.0.1:3001")
            .forEach { allowHost(it, schemes = listOf("http")) }
    }
    configureStatusPages()
    configureSerialization()
    configureMonitoring()
}
