package org.sedaiadesigns.api.lib

import io.ktor.server.application.Application
import org.sedaiadesigns.api.lib.plugins.configureMonitoring
import org.sedaiadesigns.api.lib.plugins.configureSerialization
import org.sedaiadesigns.api.lib.plugins.configureStatusPages

fun Application.configureServerPlugins() {
    configureStatusPages()
    configureSerialization()
    configureMonitoring()
}
