package org.sedaiadesigns.api.routes.portfolio

import io.ktor.http.ContentType
import io.ktor.http.HttpStatusCode
import io.ktor.server.response.respondText
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.route
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.sedaiadesigns.api.lib.projects.RenderCatalog
import org.sedaiadesigns.api.lib.projects.RenderCatalogSource

/**
 * Registers the creation routes under `/creations`.
 *
 * `GET /renders` returns the render catalog as JSON. The application mounts these
 * routes under `/v1`, making the public path `/v1/creations/renders`.
 * `GET /renders/latest/{n}` returns up to `n` renders by publish date, newest first.
 *
 * @param catalog source of the render catalog; defaults to the database-backed source.
 */
fun Route.creationRoutes(catalog: RenderCatalogSource = RenderCatalog()) {
    route("/creations") {
        get("/renders") {
            // The catalog source supplies JSON text, so return it with the JSON content type.
            call.respondText(catalog.renders(), ContentType.Application.Json)
        }
        get("/renders/latest/{n}") {
            val n = call.parameters["n"]?.toIntOrNull()
            if (n == null || n < 0) {
                call.respondText("n must be a nonnegative integer", status = HttpStatusCode.BadRequest)
                return@get
            }
            val renders = Json.parseToJsonElement(catalog.renders()).jsonArray
            val latest = renders.sortedWith(
                compareByDescending { it.jsonObject.getValue("publishDate").jsonPrimitive.content }
            ).take(n)
            call.respondText(JsonArray(latest).toString(), ContentType.Application.Json)
        }
    }
}
