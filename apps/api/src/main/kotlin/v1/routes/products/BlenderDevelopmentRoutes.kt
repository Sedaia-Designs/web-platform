package org.sedaiadesigns.api.v1.routes.products

import io.ktor.http.ContentType
import io.ktor.server.response.respond
import io.ktor.server.response.respondRedirect
import io.ktor.server.response.respondText
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.route
import org.sedaiadesigns.api.lib.exceptions.InvalidRequestException
import org.sedaiadesigns.api.lib.exceptions.ResourceNotFoundException
import org.sedaiadesigns.api.v1.lib.projects.BlenderDevelopmentCatalog
import org.sedaiadesigns.api.v1.lib.projects.BlenderDevelopmentArtifact
import org.sedaiadesigns.api.v1.lib.projects.BlenderDevelopmentCatalogSource
import org.sedaiadesigns.api.v1.lib.ApiTags
import org.sedaiadesigns.api.v1.lib.operation

private val majorPattern = Regex("^[BC][0-9]+$")

private fun branch(value: String?): String =
    value?.lowercase()?.takeIf { it == "beta" || it == "canary" }
        ?: throw InvalidRequestException("Unknown Blender Development branch")

private fun major(value: String?, branch: String): String {
    val key = value?.uppercase() ?: throw InvalidRequestException("Major version is required")
    val prefix = if (branch == "beta") 'B' else 'C'
    if (!majorPattern.matches(key) || key.first() != prefix) {
        throw InvalidRequestException("Invalid major version")
    }
    return key
}

private fun version(value: String?, major: String): String {
    val input = value ?: throw InvalidRequestException("Version is required")
    if (!Regex("^[0-9]+\\.[0-9]+\\.[0-9]+-(beta\\.[0-9]+|SNAPSHOT)$").matches(input) ||
        input.substringBefore('.') != major.drop(1)
    ) throw InvalidRequestException("Invalid version")
    return input
}

private fun BlenderDevelopmentArtifact.versionOrder(): List<Int> {
    val numbers = version.substringBefore('-').split('.').map(String::toInt)
    val prerelease = version.substringAfter("beta.", "0").toIntOrNull() ?: 0
    return numbers + prerelease
}

private val newestArtifact = Comparator<BlenderDevelopmentArtifact> { left, right ->
    val a = left.versionOrder()
    val b = right.versionOrder()
    a.indices.firstOrNull { a[it] != b[it] }?.let { a[it].compareTo(b[it]) } ?: 0
}

/**
 * Registers the Blender Development download routes under `/blender-development`, mounted
 * by the application at `/v1/products/blender-development`.
 *
 * The KDoc on each route is read by the Ktor OpenAPI compiler plugin.
 */
fun Route.blenderDevelopmentRoutes(catalog: BlenderDevelopmentCatalogSource = BlenderDevelopmentCatalog()) {
    route("/blender-development") {
        /**
         * Get the full Blender Development download catalog.
         *
         * Response: 200 Artifacts grouped by branch and major version.
         */
        get {
            call.respond(catalog.downloadCatalog())
        }.operation("get-blender-development-catalog", ApiTags.BLENDER_DEV)

        /**
         * List the versions published on a branch.
         *
         * Path: branch [String] One of `beta` or `canary`.
         *
         * Response: 200 Distinct version strings on the branch.
         * Response: 400 [org.sedaiadesigns.api.lib.exceptions.ErrorResponse] Unknown branch.
         */
        get("/{branch}") {
            val key = branch(call.parameters["branch"])
            call.respond(catalog.artifacts().filter { it.branch == key }.map { it.version }.distinct())
        }.operation("list-blender-development-versions", ApiTags.BLENDER_DEV)

        /**
         * Get the newest artifact on a branch.
         *
         * Path: branch [String] One of `beta` or `canary`.
         *
         * Response: 200 The artifact with the highest version.
         * Response: 400 [org.sedaiadesigns.api.lib.exceptions.ErrorResponse] Unknown branch.
         * Response: 404 [org.sedaiadesigns.api.lib.exceptions.ErrorResponse] The branch has no artifacts.
         */
        get("/{branch}/latest") {
            val key = branch(call.parameters["branch"])
            val latest = catalog.artifacts().filter { it.branch == key }.maxWithOrNull(newestArtifact)
                ?: throw ResourceNotFoundException("No artifacts found for branch")
            call.respond(latest)
        }.operation("get-latest-blender-development-artifact", ApiTags.BLENDER_DEV)

        /**
         * List the artifacts of one major version on a branch.
         *
         * Path: branch [String] One of `beta` or `canary`.
         * Path: major [String] Major version with its branch letter, e.g. B1 or C0.
         *
         * Response: 200 Artifacts of the major version.
         * Response: 400 [org.sedaiadesigns.api.lib.exceptions.ErrorResponse] Unknown branch or malformed major version.
         */
        get("/{branch}/{major}") {
            val key = branch(call.parameters["branch"])
            val major = major(call.parameters["major"], key)
            call.respond(catalog.artifacts().filter { it.branch == key && it.major == major })
        }.operation("list-blender-development-major-artifacts", ApiTags.BLENDER_DEV)

        /**
         * Get one version's artifact.
         *
         * Path: branch [String] One of `beta` or `canary`.
         * Path: major [String] Major version with its branch letter, e.g. B1 or C0.
         * Path: semver [String] Full version, e.g. 1.0.0-beta.3 or 0.10.0-SNAPSHOT.
         *
         * Response: 200 The artifact.
         * Response: 400 [org.sedaiadesigns.api.lib.exceptions.ErrorResponse] Unknown branch or malformed version.
         * Response: 404 [org.sedaiadesigns.api.lib.exceptions.ErrorResponse] The version does not exist.
         */
        get("/{branch}/{major}/{semver}") {
            val key = branch(call.parameters["branch"])
            val major = major(call.parameters["major"], key)
            val version = version(call.parameters["semver"], major)
            val artifact = catalog.artifacts().firstOrNull {
                it.branch == key && it.major == major && it.version == version
            } ?: throw ResourceNotFoundException("Version not found")
            call.respond(artifact)
        }.operation("get-blender-development-artifact", ApiTags.BLENDER_DEV)

        /**
         * Download an artifact.
         *
         * Path: branch [String] One of `beta` or `canary`.
         * Path: major [String] Major version with its branch letter, e.g. B1 or C0.
         * Path: semver [String] Full version, e.g. 1.0.0-beta.3 or 0.10.0-SNAPSHOT.
         * Path: fileName [String] Archive file name, e.g. BlenderPythonDevelopment-1.0.0-beta.3.zip.
         *
         * Response: 302 Redirect to the archive on the CDN.
         * Response: 400 [org.sedaiadesigns.api.lib.exceptions.ErrorResponse] Unknown branch or malformed version.
         * Response: 404 [org.sedaiadesigns.api.lib.exceptions.ErrorResponse] The artifact does not exist.
         */
        get("/{branch}/{major}/{semver}/{fileName}") {
            val key = branch(call.parameters["branch"])
            val major = major(call.parameters["major"], key)
            val version = version(call.parameters["semver"], major)
            val fileName = call.parameters["fileName"] ?: throw InvalidRequestException("File name is required")
            val artifact = catalog.artifacts().firstOrNull {
                it.branch == key && it.major == major && it.version == version && it.fileName == fileName
            } ?: throw ResourceNotFoundException("Download artifact not found")
            call.respondRedirect(catalog.downloadUrl(artifact.path))
        }.operation("download-blender-development-artifact", ApiTags.BLENDER_DEV)

        /**
         * Get the SHA-256 checksum of an artifact archive.
         *
         * Path: branch [String] One of `beta` or `canary`.
         * Path: major [String] Major version with its branch letter, e.g. B1 or C0.
         * Path: semver [String] Full version, e.g. 1.0.0-beta.3 or 0.10.0-SNAPSHOT.
         * Path: fileName [String] Archive file name, e.g. BlenderPythonDevelopment-1.0.0-beta.3.zip.
         *
         * Response: 200 Lowercase hex SHA-256 of the archive, as plain text.
         * Response: 400 [org.sedaiadesigns.api.lib.exceptions.ErrorResponse] Unknown branch or malformed version.
         * Response: 404 [org.sedaiadesigns.api.lib.exceptions.ErrorResponse] The artifact does not exist.
         */
        get("/{branch}/{major}/{semver}/{fileName}/sha") {
            val key = branch(call.parameters["branch"])
            val major = major(call.parameters["major"], key)
            val version = version(call.parameters["semver"], major)
            val fileName = call.parameters["fileName"] ?: throw InvalidRequestException("File name is required")
            val artifact = catalog.artifacts().firstOrNull {
                it.branch == key && it.major == major && it.version == version && it.fileName == fileName
            } ?: throw ResourceNotFoundException("Download artifact not found")
            call.respondText(artifact.sha256, ContentType.Text.Plain)
        }.operation("get-blender-development-artifact-checksum", ApiTags.BLENDER_DEV)
    }
}
