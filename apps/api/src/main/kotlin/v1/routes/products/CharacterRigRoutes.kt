package org.sedaiadesigns.api.v1.routes.products

import io.ktor.http.ContentType
import io.ktor.http.Parameters
import io.ktor.server.response.respond
import io.ktor.server.response.respondRedirect
import io.ktor.server.response.respondText
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.route
import org.sedaiadesigns.api.lib.exceptions.InvalidRequestException
import org.sedaiadesigns.api.lib.exceptions.ResourceNotFoundException
import org.sedaiadesigns.api.v1.lib.projects.SacrCatalog
import org.sedaiadesigns.api.v1.lib.projects.SacrCatalogSource
import org.sedaiadesigns.api.v1.lib.projects.SacrRelease
import org.sedaiadesigns.api.v1.lib.ApiTags
import org.sedaiadesigns.api.v1.lib.operation

private val branchPrefixes = mapOf("release" to "R", "beta" to "B", "canary" to "C")
private val majorPattern = Regex("^[0-9]+$")
private val versionPattern = Regex("^[0-9]+\\.[0-9]+(\\.[0-9]+)?$")

private fun branch(value: String?): String =
    value?.lowercase()?.takeIf { it in branchPrefixes }
        ?: throw InvalidRequestException("Unknown release branch")

private fun major(value: String?, branch: String): String {
    val number = value?.removePrefix(branchPrefixes.getValue(branch))
        ?: throw InvalidRequestException("Major version is required")
    if (!majorPattern.matches(number)) throw InvalidRequestException("Invalid major version")
    return "${branchPrefixes.getValue(branch)}$number"
}

private fun version(value: String?, major: String): String {
    val input = value ?: throw InvalidRequestException("Version is required")
    if (!versionPattern.matches(input)) {
        throw InvalidRequestException("Invalid version")
    }
    val semver = if (input.count { it == '.' } == 1) "${major.drop(1)}.$input" else input
    if (semver.substringBefore('.') != major.drop(1)) throw InvalidRequestException("Invalid version")
    return "${major.first()}$semver"
}

private fun Parameters.releaseVersion(): Pair<String, String> {
    val key = branch(this["branch"])
    return key to version(this["semver"], major(this["major"], key))
}

private suspend fun SacrCatalogSource.versions(branch: String): List<SacrRelease> =
    downloadCatalog().branches[branch]?.versions ?: throw ResourceNotFoundException("Branch not found")

private fun List<SacrRelease>.findVersion(version: String): SacrRelease =
    firstOrNull { it.version == version } ?: throw ResourceNotFoundException("Version not found")

/**
 * Registers the Sakura Character Rig download routes under `/sakura-character-rig`, mounted
 * by the application at `/v1/products/sakura-character-rig`.
 *
 * Path segments: `branch` is `release`, `beta` or `canary`; `major` is the major version with
 * or without its branch letter (`R7` or `7`); `semver` is `minor.patch` or
 * `major.minor.patch` (`4.1` or `7.4.1`); `build` is a build key such as `Standard` or `Lite`.
 *
 * The KDoc on each route is read by the Ktor OpenAPI compiler plugin.
 */
fun Route.characterRigRoutes(catalog: SacrCatalogSource = SacrCatalog()) {
    route("/sakura-character-rig") {
        /**
         * Get the full SACR download catalog.
         *
         * Response: 200 Every branch with its releases and builds.
         */
        get {
            call.respond(catalog.downloadCatalog())
        }.operation("get-sacr-catalog", ApiTags.SACR)

        /**
         * List the versions published on a branch, newest first.
         *
         * Path: branch [String] One of `release`, `beta` or `canary`.
         *
         * Response: 200 Version strings such as R7.4.1, newest first.
         * Response: 400 [org.sedaiadesigns.api.lib.exceptions.ErrorResponse] Unknown branch.
         * Response: 404 [org.sedaiadesigns.api.lib.exceptions.ErrorResponse] The branch has no catalog entry.
         */
        get("/{branch}") {
            val key = branch(call.parameters["branch"])
            call.respond(catalog.versions(key).map { it.version })
        }.operation("list-sacr-versions", ApiTags.SACR)

        /**
         * Get the newest release on a branch.
         *
         * Path: branch [String] One of `release`, `beta` or `canary`.
         *
         * Response: 200 The newest release with its builds.
         * Response: 400 [org.sedaiadesigns.api.lib.exceptions.ErrorResponse] Unknown branch.
         * Response: 404 [org.sedaiadesigns.api.lib.exceptions.ErrorResponse] The branch has no releases.
         */
        get("/{branch}/latest") {
            val key = branch(call.parameters["branch"])
            val latest = catalog.versions(key).firstOrNull()
                ?: throw ResourceNotFoundException("No releases found for branch")
            call.respond(latest)
        }.operation("get-latest-sacr-release", ApiTags.SACR)

        /**
         * List the releases of one major version on a branch, newest first.
         *
         * Path: branch [String] One of `release`, `beta` or `canary`.
         * Path: major [String] Major version with or without the branch letter, e.g. R7 or 7.
         *
         * Response: 200 Releases of the major version, newest first.
         * Response: 400 [org.sedaiadesigns.api.lib.exceptions.ErrorResponse] Unknown branch or malformed major version.
         * Response: 404 [org.sedaiadesigns.api.lib.exceptions.ErrorResponse] The branch has no catalog entry.
         */
        get("/{branch}/{major}") {
            val key = branch(call.parameters["branch"])
            val prefix = major(call.parameters["major"], key)
            call.respond(catalog.versions(key).filter { it.version.substringBefore('.') == prefix })
        }.operation("list-sacr-major-releases", ApiTags.SACR)

        /**
         * Get one release.
         *
         * Path: branch [String] One of `release`, `beta` or `canary`.
         * Path: major [String] Major version with or without the branch letter, e.g. R7 or 7.
         * Path: semver [String] Version as `minor.patch` or `major.minor.patch`, e.g. 4.1 or 7.4.1.
         *
         * Response: 200 The release with its builds.
         * Response: 400 [org.sedaiadesigns.api.lib.exceptions.ErrorResponse] Unknown branch or malformed version.
         * Response: 404 [org.sedaiadesigns.api.lib.exceptions.ErrorResponse] The release does not exist.
         */
        get("/{branch}/{major}/{semver}") {
            val (key, fullVersion) = call.parameters.releaseVersion()
            call.respond(catalog.versions(key).findVersion(fullVersion))
        }.operation("get-sacr-release", ApiTags.SACR)

        /**
         * Download a build.
         *
         * Path: branch [String] One of `release`, `beta` or `canary`.
         * Path: major [String] Major version with or without the branch letter, e.g. R7 or 7.
         * Path: semver [String] Version as `minor.patch` or `major.minor.patch`, e.g. 4.1 or 7.4.1.
         * Path: build [String] Build key, e.g. Standard or Lite.
         *
         * Response: 302 Redirect to the build archive on the CDN.
         * Response: 400 [org.sedaiadesigns.api.lib.exceptions.ErrorResponse] Unknown branch or malformed version.
         * Response: 404 [org.sedaiadesigns.api.lib.exceptions.ErrorResponse] The build does not exist.
         */
        get("/{branch}/{major}/{semver}/{build}") {
            val (key, fullVersion) = call.parameters.releaseVersion()
            val build = call.parameters["build"] ?: throw InvalidRequestException("Build is required")
            val artifact = catalog.artifact(key, fullVersion, build)
                ?: throw ResourceNotFoundException("Build not found")
            call.respondRedirect(catalog.downloadUrl(artifact.path))
        }.operation("download-sacr-build", ApiTags.SACR)

        /**
         * Get the SHA-256 checksum of a build archive.
         *
         * Path: branch [String] One of `release`, `beta` or `canary`.
         * Path: major [String] Major version with or without the branch letter, e.g. R7 or 7.
         * Path: semver [String] Version as `minor.patch` or `major.minor.patch`, e.g. 4.1 or 7.4.1.
         * Path: build [String] Build key, e.g. Standard or Lite.
         *
         * Response: 200 Lowercase hex SHA-256 of the archive, as plain text.
         * Response: 400 [org.sedaiadesigns.api.lib.exceptions.ErrorResponse] Unknown branch or malformed version.
         * Response: 404 [org.sedaiadesigns.api.lib.exceptions.ErrorResponse] The build does not exist.
         */
        get("/{branch}/{major}/{semver}/{build}/sha") {
            val (key, fullVersion) = call.parameters.releaseVersion()
            val build = call.parameters["build"] ?: throw InvalidRequestException("Build is required")
            val artifact = catalog.artifact(key, fullVersion, build)
                ?: throw ResourceNotFoundException("Build not found")
            call.respondText(artifact.sha256, ContentType.Text.Plain)
        }.operation("get-sacr-build-checksum", ApiTags.SACR)
    }
}
