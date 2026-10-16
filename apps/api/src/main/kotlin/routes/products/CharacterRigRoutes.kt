package org.sedaiadesigns.api.routes.products

import io.ktor.http.ContentType
import io.ktor.http.Parameters
import io.ktor.server.response.respond
import io.ktor.server.response.respondRedirect
import io.ktor.server.response.respondText
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.route
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.sedaiadesigns.api.lib.exceptions.InvalidRequestException
import org.sedaiadesigns.api.lib.exceptions.ResourceNotFoundException
import org.sedaiadesigns.api.lib.projects.SacrCatalog
import org.sedaiadesigns.api.lib.projects.SacrCatalogSource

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

private fun JsonObject.versions(branch: String): JsonArray =
    this["branches"]?.jsonObject?.get(branch)?.jsonObject?.get("versions")?.jsonArray
        ?: throw ResourceNotFoundException("Branch not found")

private fun JsonArray.findVersion(version: String): JsonObject =
    firstOrNull { it.jsonObject["version"]?.jsonPrimitive?.content == version }?.jsonObject
        ?: throw ResourceNotFoundException("Version not found")

fun Route.characterRigRoutes(catalog: SacrCatalogSource = SacrCatalog()) {
    route("/sakura-character-rig") {
        get {
            call.respond(catalog.downloadCatalog())
        }
        get("/{branch}") {
            val key = branch(call.parameters["branch"])
            val versions = catalog.downloadCatalog().versions(key)
            call.respond(JsonArray(versions.map { it.jsonObject.getValue("version") }))
        }
        get("/{branch}/latest") {
            val key = branch(call.parameters["branch"])
            val latest = catalog.downloadCatalog().versions(key).firstOrNull()
                ?: throw ResourceNotFoundException("No releases found for branch")
            call.respond(latest)
        }
        get("/{branch}/{major}") {
            val key = branch(call.parameters["branch"])
            val prefix = major(call.parameters["major"], key)
            val versions = catalog.downloadCatalog().versions(key)
            call.respond(JsonArray(versions.filter {
                it.jsonObject["version"]?.jsonPrimitive?.content?.substringBefore('.') == prefix
            }))
        }
        get("/{branch}/{major}/{semver}") {
            val (key, fullVersion) = call.parameters.releaseVersion()
            call.respond(catalog.downloadCatalog().versions(key).findVersion(fullVersion))
        }
        get("/{branch}/{major}/{semver}/{build}") {
            val (key, fullVersion) = call.parameters.releaseVersion()
            val build = call.parameters["build"] ?: throw InvalidRequestException("Build is required")
            val artifact = catalog.artifact(key, fullVersion, build)
                ?: throw ResourceNotFoundException("Build not found")
            call.respondRedirect(catalog.downloadUrl(artifact.path))
        }
        get("/{branch}/{major}/{semver}/{build}/sha") {
            val (key, fullVersion) = call.parameters.releaseVersion()
            val build = call.parameters["build"] ?: throw InvalidRequestException("Build is required")
            val artifact = catalog.artifact(key, fullVersion, build)
                ?: throw ResourceNotFoundException("Build not found")
            call.respondText(artifact.sha256, ContentType.Text.Plain)
        }
    }
}
