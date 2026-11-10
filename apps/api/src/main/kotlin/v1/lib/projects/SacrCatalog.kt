package org.sedaiadesigns.api.v1.lib.projects

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import io.ktor.openapi.JsonSchema
import kotlinx.serialization.Serializable
import org.sedaiadesigns.api.v1.lib.CATALOG_CACHE_TTL
import org.sedaiadesigns.api.lib.CachedValue
import org.sedaiadesigns.api.v1.lib.ProjectDatabase
import org.sedaiadesigns.api.v1.lib.catalogJson
import org.sedaiadesigns.api.v1.lib.projectDownloadUrl

/** The published download path and checksum for one build. */
data class SacrArtifact(val path: String, val sha256: String)

/** One downloadable build of a SACR release, e.g. Standard or Lite. */
@Serializable
@JsonSchema.Description("One downloadable build of a SACR release.")
data class SacrBuild(
    @JsonSchema.Description("Build identifier used in download paths, e.g. `Standard`, `Lite` or `Pack`.")
    val buildKey: String,
    @JsonSchema.Description("Name shown to readers.")
    val label: String,
    val fileName: String,
    @JsonSchema.Description(
        "Path of the archive under `https://assets.sedaia-designs.org/downloads/`, " +
            "e.g. `blender/sakura-character-rig/release/R7/7.4.1/SACR.R7.4.1-Lite.zip`.",
    )
    val path: String,
    @JsonSchema.Description("Archive size in bytes.")
    val sizeBytes: Long,
    @JsonSchema.Description("Lowercase hex SHA-256 of the archive.")
    @JsonSchema.Pattern("^[0-9a-f]{64}$")
    val sha256: String,
    val notes: String? = null,
)

/** One SACR release and its builds. */
@Serializable
@JsonSchema.Description("One SACR release and its builds.")
data class SacrRelease(
    @JsonSchema.Description("Branch letter (`R`, `B` or `C`) followed by the semantic version, e.g. `R7.4.1`.")
    val version: String,
    @JsonSchema.Description("Release date.")
    @JsonSchema.Format("date")
    val date: String? = null,
    @JsonSchema.Description("Blender version the release targets, e.g. `5.0`.")
    val blenderVersion: String? = null,
    @JsonSchema.Description(
        "How blenderVersion was determined: `stated` in the release, or the Blender version " +
            "`current at release`. Present exactly when blenderVersion is.",
    )
    val blenderVersionBasis: String? = null,
    @JsonSchema.Description("Version the changelog is filed under, e.g. `7.4.1`.")
    val changelogRef: String? = null,
    @JsonSchema.Description("Changelog sections, such as `Added` or `Fixed`, each mapped to a Markdown list.")
    val changelog: Map<String, String>? = null,
    @JsonSchema.Description("Downloadable builds, in display order.")
    val builds: List<SacrBuild> = emptyList(),
)

/** A SACR release channel and its releases, newest first. */
@Serializable
@JsonSchema.Description("A release channel and its releases.")
data class SacrBranch(
    val description: String,
    @JsonSchema.Description("Releases on the branch, newest first.")
    val versions: List<SacrRelease> = emptyList(),
)

/** The SACR download catalog, as built by the `sacr_download_catalog` database view. */
@Serializable
@JsonSchema.Description("Every SACR branch with its releases and builds.")
data class SacrCatalogResponse(
    val name: String,
    @JsonSchema.Description("Host application of the product.")
    val software: String,
    @JsonSchema.Description("Branches keyed by `release`, `beta` or `canary`.")
    val branches: Map<String, SacrBranch>,
)

interface SacrCatalogSource {
    suspend fun downloadCatalog(): SacrCatalogResponse
    suspend fun artifact(branch: String, version: String, build: String): SacrArtifact?
    fun downloadUrl(path: String): String
}

class SacrCatalog : SacrCatalogSource {
    private val cache = CachedValue(CATALOG_CACHE_TTL, ::load)

    override suspend fun downloadCatalog(): SacrCatalogResponse = cache.get()

    private fun load(): SacrCatalogResponse = ProjectDatabase.dataSource.connection.use { connection ->
        connection.prepareStatement("SELECT data::text FROM sacr_download_catalog").use { statement ->
            statement.executeQuery().use { result ->
                check(result.next()) { "SACR download catalog is empty" }
                catalogJson.decodeFromString<SacrCatalogResponse>(result.getString(1))
            }
        }
    }

    // Build lookups are per download and not cached, but still run off the request threads.
    override suspend fun artifact(branch: String, version: String, build: String): SacrArtifact? =
        withContext(Dispatchers.IO) { lookup(branch, version, build) }

    private fun lookup(branch: String, version: String, build: String): SacrArtifact? =
        ProjectDatabase.dataSource.connection.use { connection ->
            connection.prepareStatement(
                "SELECT cdn_path, sha256 FROM sacr_artifacts " +
                    "WHERE branch_key = ? AND version = ? AND build_key = ?",
            ).use { statement ->
                statement.setString(1, branch)
                statement.setString(2, version)
                statement.setString(3, build)
                statement.executeQuery().use { result ->
                    if (result.next()) SacrArtifact(result.getString(1), result.getString(2).trim()) else null
                }
            }
        }

    override fun downloadUrl(path: String): String =
        projectDownloadUrl(path, "SACR_CDN_ORIGIN")

}
