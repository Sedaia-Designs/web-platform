package org.sedaiadesigns.api

import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.server.testing.testApplication
import kotlin.test.Test
import kotlin.test.assertEquals

class ApplicationTest {
    @Test
    fun healthEndpointReturnsJson() = testApplication {
        application { module() }

        val response = client.get("/v1/health")

        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals(
            ContentType.Application.Json,
            ContentType.parse(response.headers[HttpHeaders.ContentType]!!).withoutParameters(),
        )
        assertEquals("{\"status\":\"ok\"}", response.bodyAsText())
    }

    @Test
    fun unknownRouteReturnsStructuredNotFound() = testApplication {
        application { module() }

        val response = client.get("/v1/missing")

        assertEquals(HttpStatusCode.NotFound, response.status)
        assertEquals("{\"code\":\"not_found\",\"message\":\"API route not found\"}", response.bodyAsText())
    }
}
