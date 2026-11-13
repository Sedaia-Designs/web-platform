package org.sedaiadesigns.api.v1

import org.sedaiadesigns.api.module

import io.ktor.client.request.get
import io.ktor.client.request.options
import io.ktor.client.request.header
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.server.testing.testApplication
import kotlin.test.Test
import kotlin.test.assertEquals

class ApplicationTest {
    @Test
    fun corsAllowsBothFrontendOriginsAndLocalDevelopment() = testApplication {
        application { module() }

        for (origin in listOf(
            "https://sedaia-designs.org",
            "https://dev.sedaia-designs.org",
            "https://sakura-sedaia.com",
            "https://dev.sakura-sedaia.com",
            "http://localhost:3002",
            "http://localhost:3003",
            "http://localhost:3004",
            "http://localhost:4321",
        )) {
            val response = client.get("/v1/health") { header(HttpHeaders.Origin, origin) }
            assertEquals(origin, response.headers[HttpHeaders.AccessControlAllowOrigin])

            val preflight = client.options("/v1/health") {
                header(HttpHeaders.Origin, origin)
                header(HttpHeaders.AccessControlRequestMethod, "GET")
            }
            assertEquals(HttpStatusCode.OK, preflight.status)
            assertEquals(origin, preflight.headers[HttpHeaders.AccessControlAllowOrigin])
        }
    }

    @Test
    fun corsRejectsUnlistedOrigins() = testApplication {
        application { module() }

        val response = client.get("/v1/health") {
            header(HttpHeaders.Origin, "https://other.example")
        }
        assertEquals(null, response.headers[HttpHeaders.AccessControlAllowOrigin])
    }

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

    @Test
    fun projectRoutesAreMountedUnderV1() = testApplication {
        application { module() }

        assertEquals(
            HttpStatusCode.BadRequest,
            client.get("/v1/products/sakura-character-rig/unknown").status,
        )
        assertEquals(
            HttpStatusCode.BadRequest,
            client.get("/v1/products/blender-development/unknown").status,
        )
    }
}
