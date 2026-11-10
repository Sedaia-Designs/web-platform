package org.sedaiadesigns.api.v1.lib.projects

import io.ktor.openapi.JsonSchema
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import org.sedaiadesigns.api.v1.lib.CATALOG_CACHE_TTL
import org.sedaiadesigns.api.lib.CachedValue
import org.sedaiadesigns.api.v1.lib.ProjectDatabase
import org.sedaiadesigns.api.v1.lib.projectDownloadUrl

@Serializable
@JsonSchema.Description("One downloadable Blender Dev plugin archive.")
data class BlenderDevelopmentArtifact(
    @JsonSchema.Description(
        "Semantic version with a `beta.N` or `SNAPSHOT` pre-release label, e.g. `1.0.0-beta.3`.",
    )
    val version: String,
    val fileName: String,
    @JsonSchema.Description("Path of the archive under `https://assets.sedaia-designs.org/downloads/`.")
    val path: String,
    @JsonSchema.Description("Release date.")
    @JsonSchema.Format("date")
    val date: String?,
    @JsonSchema.Description("Archive size for display, e.g. `3.5 MB`.")
    val size: String?,
    @JsonSchema.Description("Archive size in bytes.")
    val sizeBytes: Long,
    @JsonSchema.Description("Lowercase hex SHA-256 of the archive.")
    @JsonSchema.Pattern("^[0-9a-f]{64}$")
    val sha256: String,
    @JsonSchema.Description("Release notes.")
    val notes: String?,
    val license: String?,
    @JsonSchema.Description("`beta` or `canary`.")
    val branch: String,
    @JsonSchema.Description("Major version with its branch letter: `B` for beta, `C` for canary.")
    val major: String,
)

@Serializable
@JsonSchema.Description("Every Blender Dev artifact, grouped by branch and then by major version.")
data class BlenderDevelopmentCatalogResponse(
    val name: String = "Blender Development",
    @JsonSchema.Description("Branch (`beta` or `canary`) mapped to major version (e.g. `B1`) mapped to its artifacts.")
    val branches: Map<String, Map<String, List<BlenderDevelopmentArtifact>>>,
)

interface BlenderDevelopmentCatalogSource {
    suspend fun artifacts(): List<BlenderDevelopmentArtifact>
    suspend fun downloadCatalog(): BlenderDevelopmentCatalogResponse =
        BlenderDevelopmentCatalogResponse(
            branches = artifacts().groupBy { it.branch }
                .mapValues { (_, artifacts) -> artifacts.groupBy { it.major } },
        )
    fun downloadUrl(path: String): String
}

class BlenderDevelopmentCatalog : BlenderDevelopmentCatalogSource {
    private val cache = CachedValue(CATALOG_CACHE_TTL, ::load)

    override suspend fun downloadCatalog(): BlenderDevelopmentCatalogResponse = cache.get()

    private fun load(): BlenderDevelopmentCatalogResponse =
        ProjectDatabase.dataSource.connection.use { connection ->
            connection.prepareStatement("SELECT data::text FROM blender_development_download_catalog").use { statement ->
                statement.executeQuery().use { result ->
                    check(result.next()) { "Blender Development download catalog is empty" }
                    Json.decodeFromString<BlenderDevelopmentCatalogResponse>(result.getString(1))
                }
            }
        }

    override suspend fun artifacts(): List<BlenderDevelopmentArtifact> =
        downloadCatalog().branches.values.flatMap { majors -> majors.values.flatten() }

    override fun downloadUrl(path: String): String =
        projectDownloadUrl(path, "BLENDER_DEVELOPMENT_CDN_ORIGIN")
}
