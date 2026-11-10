package org.sedaiadesigns.api.v1.lib

import io.ktor.server.routing.Route
import io.ktor.server.routing.openapi.describe
import io.ktor.utils.io.ExperimentalKtorApi

/**
 * OpenAPI tag names. The documentation app shows each tag as a sidebar group, so the names
 * are written for readers. Set through [operation], because comment `Tag:` annotations split
 * names on spaces.
 */
object ApiTags {
    const val HEALTH = "Health"
    const val SACR = "Sakura Character Rig"
    const val BLENDER_DEV = "Blender Dev"
    const val CREATIONS = "Creations"
}

/**
 * Sets the route's OpenAPI `operationId` and tag, which the comment annotations cannot express.
 *
 * IDs are kebab-case and stable: the documentation app uses them as page URLs
 * (`/api/operations/<id>/`), and generated clients use them as function names.
 *
 * @param tag one of [ApiTags].
 */
@OptIn(ExperimentalKtorApi::class)
fun Route.operation(id: String, tag: String): Route = describe {
    operationId = id
    tag(tag)
}
