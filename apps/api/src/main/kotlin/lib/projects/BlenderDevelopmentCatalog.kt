package org.sedaiadesigns.api.lib.projects

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import org.sedaiadesigns.api.lib.CATALOG_CACHE_TTL
import org.sedaiadesigns.api.lib.CachedValue
import org.sedaiadesigns.api.lib.ProjectDatabase
import org.sedaiadesigns.api.lib.projectDownloadUrl

@Serializable
data class BlenderDevelopmentArtifact(
    val version: String,
    val fileName: String,
    val path: String,
    val date: String?,
    val size: String?,
    val sizeBytes: Long,
    val sha256: String,
    val notes: String?,
    val license: String?,
    val branch: String,
    val major: String,
)

@Serializable
data class BlenderDevelopmentCatalogResponse(
    val name: String = "Blender Development",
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
