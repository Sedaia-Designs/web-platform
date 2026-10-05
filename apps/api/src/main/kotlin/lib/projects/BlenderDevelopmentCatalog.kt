package org.sedaiadesigns.api.lib.projects

import kotlinx.serialization.Serializable
import org.sedaiadesigns.api.lib.ProjectDatabase
import org.sedaiadesigns.api.lib.projectDownloadUrl

private const val CDN_DIRECTORY = "downloads/jetbrains/blender-pycharm"
private val artifactName = Regex("^BlenderPythonDevelopment-(\\d+\\.\\d+\\.\\d+)-(beta\\.\\d+|SNAPSHOT)\\.zip$")

@Serializable
data class BlenderDevelopmentArtifact(
    val version: String,
    val fileName: String,
    val path: String,
    val date: String?,
    val size: String?,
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
    fun artifacts(): List<BlenderDevelopmentArtifact>
    fun downloadUrl(path: String): String
}

class BlenderDevelopmentCatalog : BlenderDevelopmentCatalogSource {
    override fun artifacts(): List<BlenderDevelopmentArtifact> =
        ProjectDatabase.dataSource.connection.use { connection ->
            connection.prepareStatement(
                """SELECT published_artifact_path,
                          build_data ->> 'date', build_data ->> 'size',
                          build_data ->> 'notes', build_data ->> 'license'
                   FROM project_blender_development_artifacts
                   WHERE published_artifact_path IS NOT NULL
                     AND COALESCE(build_data ->> 'disabled', 'false') <> 'true'
                   ORDER BY branch_order, version_order""",
            ).use { statement ->
                statement.executeQuery().use { result ->
                    buildList {
                        while (result.next()) {
                            val fileName = result.getString(1).substringAfterLast('/')
                            val match = artifactName.matchEntire(fileName) ?: continue
                            val semver = match.groupValues[1]
                            val suffix = match.groupValues[2]
                            val branch = if (suffix.startsWith("beta.")) "beta" else "canary"
                            val major = (if (branch == "beta") "B" else "C") + semver.substringBefore('.')
                            add(
                                BlenderDevelopmentArtifact(
                                    version = "$semver-$suffix",
                                    fileName = fileName,
                                    path = "$CDN_DIRECTORY/$branch/$major/$fileName",
                                    date = result.getString(2),
                                    size = result.getString(3),
                                    notes = result.getString(4),
                                    license = result.getString(5),
                                    branch = branch,
                                    major = major,
                                ),
                            )
                        }
                    }
                }
            }
        }

    override fun downloadUrl(path: String): String =
        projectDownloadUrl(path, "BLENDER_DEVELOPMENT_CDN_ORIGIN")
}
