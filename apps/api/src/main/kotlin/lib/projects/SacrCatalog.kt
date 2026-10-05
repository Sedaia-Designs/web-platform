package org.sedaiadesigns.api.lib.projects

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import org.sedaiadesigns.api.lib.ProjectDatabase
import org.sedaiadesigns.api.lib.projectDownloadUrl

/** The published download path and checksum for one build. */
data class SacrArtifact(val path: String, val sha256: String)

interface SacrCatalogSource {
    fun downloadCatalog(): JsonObject
    fun artifact(branch: String, version: String, build: String): SacrArtifact?
    fun downloadUrl(path: String): String
}

class SacrCatalog : SacrCatalogSource {
    override fun downloadCatalog(): JsonObject = ProjectDatabase.dataSource.connection.use { connection ->
        connection.prepareStatement("SELECT data::text FROM sacr_download_catalog").use { statement ->
            statement.executeQuery().use { result ->
                check(result.next()) { "SACR download catalog is empty" }
                Json.parseToJsonElement(result.getString(1)).let { it as JsonObject }
            }
        }
    }

    override fun artifact(branch: String, version: String, build: String): SacrArtifact? =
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
