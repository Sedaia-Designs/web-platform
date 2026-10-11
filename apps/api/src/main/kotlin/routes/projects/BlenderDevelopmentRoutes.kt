package org.sedaiadesigns.api.routes.projects

import io.ktor.http.ContentType
import io.ktor.server.response.respond
import io.ktor.server.response.respondRedirect
import io.ktor.server.response.respondText
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.route
import org.sedaiadesigns.api.lib.exceptions.InvalidRequestException
import org.sedaiadesigns.api.lib.exceptions.ResourceNotFoundException
import org.sedaiadesigns.api.lib.projects.BlenderDevelopmentCatalog
import org.sedaiadesigns.api.lib.projects.BlenderDevelopmentArtifact
import org.sedaiadesigns.api.lib.projects.BlenderDevelopmentCatalogSource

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

fun Route.blenderDevelopmentRoutes(catalog: BlenderDevelopmentCatalogSource = BlenderDevelopmentCatalog()) {
    route("/blender-development") {
        get {
            call.respond(catalog.downloadCatalog())
        }
        get("/{branch}") {
            val key = branch(call.parameters["branch"])
            call.respond(catalog.artifacts().filter { it.branch == key }.map { it.version }.distinct())
        }
        get("/{branch}/latest") {
            val key = branch(call.parameters["branch"])
            val latest = catalog.artifacts().filter { it.branch == key }.maxWithOrNull(newestArtifact)
                ?: throw ResourceNotFoundException("No artifacts found for branch")
            call.respond(latest)
        }
        get("/{branch}/{major}") {
            val key = branch(call.parameters["branch"])
            val major = major(call.parameters["major"], key)
            call.respond(catalog.artifacts().filter { it.branch == key && it.major == major })
        }
        get("/{branch}/{major}/{semver}") {
            val key = branch(call.parameters["branch"])
            val major = major(call.parameters["major"], key)
            val version = version(call.parameters["semver"], major)
            val artifact = catalog.artifacts().firstOrNull {
                it.branch == key && it.major == major && it.version == version
            } ?: throw ResourceNotFoundException("Version not found")
            call.respond(artifact)
        }
        get("/{branch}/{major}/{semver}/{fileName}") {
            val key = branch(call.parameters["branch"])
            val major = major(call.parameters["major"], key)
            val version = version(call.parameters["semver"], major)
            val fileName = call.parameters["fileName"] ?: throw InvalidRequestException("File name is required")
            val artifact = catalog.artifacts().firstOrNull {
                it.branch == key && it.major == major && it.version == version && it.fileName == fileName
            } ?: throw ResourceNotFoundException("Download artifact not found")
            call.respondRedirect(catalog.downloadUrl(artifact.path))
        }
        get("/{branch}/{major}/{semver}/{fileName}/sha") {
            val key = branch(call.parameters["branch"])
            val major = major(call.parameters["major"], key)
            val version = version(call.parameters["semver"], major)
            val fileName = call.parameters["fileName"] ?: throw InvalidRequestException("File name is required")
            val artifact = catalog.artifacts().firstOrNull {
                it.branch == key && it.major == major && it.version == version && it.fileName == fileName
            } ?: throw ResourceNotFoundException("Download artifact not found")
            call.respondText(artifact.sha256, ContentType.Text.Plain)
        }
    }
}
