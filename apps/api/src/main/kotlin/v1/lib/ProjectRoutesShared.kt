package org.sedaiadesigns.api.v1.lib

import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource
import java.net.URI
import org.sedaiadesigns.api.lib.readSecret
import kotlinx.serialization.json.Json
import kotlin.time.Duration.Companion.minutes

/** One connection pool shared by the public project catalogs. */
internal object ProjectDatabase {
    val dataSource: HikariDataSource by lazy {
        val databaseUrl = System.getenv("DATABASE_URL")
            ?: readSecret("sedaia-platform-api", "neon-database-url", "1")
        val uri = URI(databaseUrl)
        require(uri.scheme == "postgres" || uri.scheme == "postgresql") {
            "DATABASE_URL must use a PostgreSQL URL"
        }
        val credentials = uri.userInfo?.split(':', limit = 2)
            ?: error("DATABASE_URL is missing database credentials")
        HikariDataSource(HikariConfig().apply {
            jdbcUrl = "jdbc:postgresql://${uri.host}${if (uri.port > 0) ":${uri.port}" else ""}${uri.rawPath}" +
                (uri.rawQuery?.let { "?$it" } ?: "")
            username = credentials[0]
            password = credentials.getOrElse(1) { "" }
            maximumPoolSize = 5
            poolName = "project-catalog"
        })
    }
}

/**
 * Decoder for the catalog views. Unknown keys are ignored so that adding a column to a
 * view does not break the API before the matching DTO field is added.
 */
internal val catalogJson = Json { ignoreUnknownKeys = true }

/** How long a catalog read from the database is reused before it is read again. */
internal val CATALOG_CACHE_TTL = 5.minutes

internal fun projectDownloadUrl(path: String, originVariable: String): String =
    "${System.getenv(originVariable)?.trimEnd('/') ?: "https://assets.sedaia-designs.org"}/downloads/${path.trimStart('/')}"
