package org.sedaiadesigns.api.lib.exceptions

import kotlinx.serialization.Serializable

@Serializable
data class ErrorResponse(val code: String, val message: String)
