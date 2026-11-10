package org.sedaiadesigns.api.v1.response

import io.ktor.openapi.JsonSchema
import kotlinx.serialization.Serializable

@Serializable
@JsonSchema.Description("Service status.")
data class HealthResponse(
    @JsonSchema.Description("Always `ok` when the API answers.")
    val status: String,
)
