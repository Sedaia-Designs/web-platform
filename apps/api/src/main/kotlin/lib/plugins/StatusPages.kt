package org.sedaiadesigns.api.lib.plugins

import io.ktor.http.HttpStatusCode
import io.ktor.server.application.Application
import io.ktor.server.application.install
import io.ktor.server.plugins.statuspages.StatusPages
import io.ktor.server.response.respond
import org.sedaiadesigns.api.lib.exceptions.ErrorResponse
import org.sedaiadesigns.api.lib.exceptions.FeatureNotImplementedException
import org.sedaiadesigns.api.lib.exceptions.InvalidRequestException
import org.sedaiadesigns.api.lib.exceptions.ResourceNotFoundException
import org.sedaiadesigns.api.lib.exceptions.UpstreamServiceException

fun Application.configureStatusPages() {
    val applicationLog = environment.log

    install(StatusPages) {
        status(HttpStatusCode.NotFound) { call, status ->
            call.respond(status, ErrorResponse("not_found", "API route not found"))
        }
        exception<ResourceNotFoundException> { call, cause ->
            call.respond(HttpStatusCode.NotFound, ErrorResponse("not_found", cause.message ?: "Not found"))
        }
        exception<InvalidRequestException> { call, cause ->
            call.respond(HttpStatusCode.BadRequest, ErrorResponse("invalid_request", cause.message ?: "Invalid request"))
        }
        exception<FeatureNotImplementedException> { call, cause ->
            call.respond(HttpStatusCode.NotImplemented, ErrorResponse("not_implemented", cause.message ?: "Feature not implemented"))
        }
        exception<UpstreamServiceException> { call, cause ->
            call.respond(HttpStatusCode.BadGateway, ErrorResponse("upstream_error", cause.message ?: "Upstream provider request failed"))
        }
        exception<Throwable> { call, cause ->
            applicationLog.error("Unhandled request failure (${cause::class.qualifiedName})", cause)
            call.respond(HttpStatusCode.InternalServerError, ErrorResponse("internal_error", "The request could not be completed"))
        }
    }
}
