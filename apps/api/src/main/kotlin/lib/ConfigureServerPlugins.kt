package org.sedaiadesigns.api.lib

import io.ktor.server.application.Application
import org.sedaiadesigns.api.lib.plugins.configureCrossOrigin
import org.sedaiadesigns.api.lib.plugins.configureMonitoring
import org.sedaiadesigns.api.lib.plugins.configureSerialization
import org.sedaiadesigns.api.lib.plugins.configureStatusPages

/**
 * Installs the common Ktor server plugins required by the application.
 *
 * Configures cross-origin request handling, centralized status and exception
 * responses, JSON content negotiation, and request logging. This function groups
 * the server-wide plugin setup that should be applied before routes are installed.
 */
fun Application.configureServerPlugins() {
    configureCrossOrigin()
    configureStatusPages()
    configureSerialization()
    configureMonitoring()
}
