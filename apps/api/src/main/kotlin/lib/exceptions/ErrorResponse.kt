package org.sedaiadesigns.api.lib.exceptions

import io.ktor.openapi.JsonSchema
import kotlinx.serialization.Serializable

/** The body of every error response; see `StatusPages.kt` for the code each exception maps to. */
@Serializable
@JsonSchema.Description("The body of every error response.")
data class ErrorResponse(
    @JsonSchema.Description(
        "Machine-readable error kind: `invalid_request` (400), `not_found` (404), " +
            "`internal_error` (500), `not_implemented` (501) or `upstream_error` (502).",
    )
    val code: String,
    @JsonSchema.Description("Human-readable explanation. Do not parse it; it can change.")
    val message: String,
)
