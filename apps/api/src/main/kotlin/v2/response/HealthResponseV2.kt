package org.sedaiadesigns.api.v2.response

import io.ktor.openapi.JsonSchema
import kotlinx.serialization.Serializable

@Serializable
@JsonSchema.Description("Service status.")
data class HealthResponseV2(
    @JsonSchema.Description("Always `ok` when the API answers.")
    val message: String
) {
}