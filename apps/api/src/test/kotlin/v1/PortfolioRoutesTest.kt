package org.sedaiadesigns.api.v1

import org.sedaiadesigns.api.configureApi

import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.http.HttpStatusCode
import io.ktor.server.testing.testApplication
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.sedaiadesigns.api.v1.lib.projects.RenderCatalogEntry
import org.sedaiadesigns.api.v1.lib.projects.RenderCatalogSource
import kotlin.test.Test
import kotlin.test.assertEquals

class PortfolioRoutesTest {
    private fun render(slug: String, publishDate: String) = RenderCatalogEntry(
        slug = slug,
        displayName = slug.replaceFirstChar(Char::uppercase),
        publishDate = publishDate,
        basePath = "/${publishDate.take(4)}/$slug/",
        originalImage = "$slug.avif",
        imagePath = "/${publishDate.take(4)}/$slug/$slug.avif",
        description = "",
        tags = listOf("render"),
        uploadTimestamp = "${publishDate}T00:00:00+00:00",
        contentHash = "0".repeat(64),
    )

    private fun catalogOf(vararg renders: RenderCatalogEntry) = object : RenderCatalogSource {
        override suspend fun renders(): List<RenderCatalogEntry> = renders.toList()
    }

    private fun slugs(body: String) =
        Json.parseToJsonElement(body).jsonArray.map { it.jsonObject.getValue("slug").jsonPrimitive.content }

    @Test
    fun rendersRouteReturnsCatalog() = testApplication {
        application { configureApi(renderCatalog = catalogOf(render("sakura", "2020-05-01"))) }

        val response = client.get("/v1/creations/renders")
        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals(
            """[{"slug":"sakura","displayName":"Sakura","publishDate":"2020-05-01","basePath":"/2020/sakura/",""" +
                """"originalImage":"sakura.avif","imagePath":"/2020/sakura/sakura.avif","description":"",""" +
                """"tags":["render"],"uploadTimestamp":"2020-05-01T00:00:00+00:00","contentHash":"${"0".repeat(64)}"}]""",
            response.bodyAsText(),
        )
    }

    @Test
    fun latestRendersAreLimitedAndSortedByPublishDate() = testApplication {
        application {
            configureApi(
                renderCatalog = catalogOf(
                    render("old", "2020-01-01"),
                    render("new", "2024-01-01"),
                    render("middle", "2022-01-01"),
                ),
            )
        }

        val response = client.get("/v1/creations/renders/latest/2")
        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals(listOf("new", "middle"), slugs(response.bodyAsText()))

        for (n in listOf("-1", "nope")) {
            val invalid = client.get("/v1/creations/renders/latest/$n")
            assertEquals(HttpStatusCode.BadRequest, invalid.status)
            assertEquals(
                """{"code":"invalid_request","message":"n must be a nonnegative integer"}""",
                invalid.bodyAsText(),
            )
        }
    }
}
