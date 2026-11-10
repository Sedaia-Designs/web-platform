package org.sedaiadesigns.api.lib.plugins

import io.ktor.http.HttpHeaders
import io.ktor.http.HttpMethod
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.createRouteScopedPlugin
import io.ktor.server.application.hooks.ResponseBodyReadyForSend
import io.ktor.server.request.httpMethod
import kotlin.time.Duration
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.minutes

/** Header read by shared caches (Vercel, Cloudflare) in place of `Cache-Control`; browsers ignore it. */
const val CDN_CACHE_CONTROL = "CDN-Cache-Control"

class PublicCacheHeadersConfig {
    /** How long a browser reuses a response without asking again. */
    var browserMaxAge: Duration = 1.minutes

    /** How long a shared cache treats a response as fresh. */
    var cdnMaxAge: Duration = 5.minutes

    /**
     * How long after [cdnMaxAge] a shared cache may still serve the stale response while it
     * fetches a fresh one in the background. This is what hides an API cold start from readers.
     */
    var staleWhileRevalidate: Duration = 1.days
}

/**
 * Marks successful `GET` and `HEAD` responses of the routes it is installed on as publicly
 * cacheable: briefly by browsers through `Cache-Control`, and longer by the CDN in front of
 * the API through `CDN-Cache-Control` with `stale-while-revalidate`.
 *
 * Redirects (3xx) are cached like 2xx responses. Error responses, including those written by
 * StatusPages, are left without cache headers so a transient failure is never cached.
 */
val PublicCacheHeaders = createRouteScopedPlugin("PublicCacheHeaders", ::PublicCacheHeadersConfig) {
    val browserCacheControl = "public, max-age=${pluginConfig.browserMaxAge.inWholeSeconds}"
    val cdnCacheControl = "public, max-age=${pluginConfig.cdnMaxAge.inWholeSeconds}, " +
        "stale-while-revalidate=${pluginConfig.staleWhileRevalidate.inWholeSeconds}"

    on(ResponseBodyReadyForSend) { call, content ->
        val method = call.request.httpMethod
        if (method != HttpMethod.Get && method != HttpMethod.Head) return@on
        val status = content.status ?: call.response.status() ?: HttpStatusCode.OK
        if (status.value !in 200..399) return@on

        call.response.headers.append(HttpHeaders.CacheControl, browserCacheControl)
        call.response.headers.append(CDN_CACHE_CONTROL, cdnCacheControl)
    }
}
