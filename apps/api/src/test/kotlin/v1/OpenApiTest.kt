package org.sedaiadesigns.api.v1

import org.sedaiadesigns.api.module

import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.server.testing.testApplication
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/**
 * Checks the OpenAPI document generated from the routing tree by the Ktor compiler plugin.
 *
 * `openapi.json` in the project root is a committed snapshot of the generated document, so
 * API contract changes show up in review and frontend types can be generated from it.
 * Regenerate it after changing a route or DTO with `npx nx run api:openapi`.
 */
class OpenApiTest {
    private val snapshot = File("openapi.json")
    private val prettyJson = Json { prettyPrint = true }

    @Test
    fun documentIsServedAsJsonAndMatchesTheCommittedSnapshot() = testApplication {
        application { module() }

        val response = client.get("/v1/openapi.json")
        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals(
            ContentType.Application.Json,
            ContentType.parse(response.headers[HttpHeaders.ContentType]!!).withoutParameters(),
        )

        val generated = prettyJson.encodeToString(JsonElement.serializer(), Json.parseToJsonElement(response.bodyAsText())) + "\n"
        if (System.getenv("UPDATE_OPENAPI") == "1") {
            snapshot.writeText(generated)
            return@testApplication
        }
        if (!snapshot.exists() || snapshot.readText() != generated) {
            fail("apps/api/openapi.json is out of date; run `npx nx run api:openapi` and commit the result")
        }
    }

    @Test
    fun everyOperationIsDocumented() = testApplication {
        application { module() }
        val document = Json.parseToJsonElement(client.get("/v1/openapi.json").bodyAsText()).jsonObject

        val paths = document.getValue("paths").jsonObject
        assertTrue("/v1/openapi.json" !in paths, "the spec route should hide itself")

        // Ktor numbers a schema (`SacrRelease2`) when two inferences of one class compare unequal,
        // which @JsonSchema.Example and @JsonSchema.Enum annotations currently cause.
        val duplicated = document.getValue("components").jsonObject.getValue("schemas").jsonObject.keys
            .filter { Regex("\\d+$").containsMatchIn(it) }
        assertEquals(emptyList(), duplicated, "duplicated schemas; avoid @JsonSchema.Example and @JsonSchema.Enum")

        val operationIds = mutableListOf<String>()
        for ((path, item) in paths) {
            for ((method, operation) in item.jsonObject) {
                val name = "${method.uppercase()} $path"
                val fields = operation.jsonObject
                assertTrue(fields["summary"]?.jsonPrimitive?.content.orEmpty().isNotBlank(), "$name has no summary")
                assertTrue(fields["tags"]?.jsonArray?.isNotEmpty() == true, "$name has no tag")
                val operationId = fields["operationId"]?.jsonPrimitive?.content
                assertTrue(
                    operationId != null && Regex("^[a-z]+(-[a-z]+)*$").matches(operationId),
                    "$name needs a kebab-case operationId (see lib/OpenApi.kt)",
                )
                operationIds += operationId
                for (parameter in fields["parameters"]?.jsonArray.orEmpty()) {
                    val parameterName = parameter.jsonObject["name"]?.jsonPrimitive?.content
                    assertTrue(
                        parameter.jsonObject["description"]?.jsonPrimitive?.content.orEmpty().isNotBlank(),
                        "$name parameter $parameterName has no description (a colon in its comment line hides it)",
                    )
                }

                val responses = fields.getValue("responses").jsonObject
                assertTrue(responses.keys.any { it.startsWith("2") || it.startsWith("3") }, "$name has no success response")
                for ((status, response) in responses) {
                    val description = response.jsonObject["description"]?.jsonPrimitive?.content.orEmpty()
                    assertTrue(description.isNotBlank(), "$name $status has no description")
                    if (status.first() == '4' || status.first() == '5') {
                        val schema = response.jsonObject["content"]?.jsonObject
                            ?.get("application/json")?.jsonObject?.get("schema")?.jsonObject
                        assertEquals(
                            "#/components/schemas/ErrorResponse",
                            schema?.get("\$ref")?.jsonPrimitive?.content,
                            "$name $status should use the ErrorResponse schema " +
                                "(annotate it as [org.sedaiadesigns.api.lib.exceptions.ErrorResponse])",
                        )
                    }
                }
            }
        }
        assertEquals(operationIds.size, operationIds.toSet().size, "operationIds must be unique: $operationIds")
    }
}
