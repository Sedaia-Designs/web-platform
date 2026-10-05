package org.sedaiadesigns.api.lib

import com.google.cloud.secretmanager.v1.SecretManagerServiceClient
import com.google.cloud.secretmanager.v1.SecretVersionName
import java.nio.charset.StandardCharsets

/** Reads one secret version using the runtime's Application Default Credentials. */
fun readSecret(projectId: String, secretId: String, versionId: String): String {
    require(projectId.isNotBlank()) { "A Google Cloud project ID is required" }
    require(secretId.isNotBlank()) { "A secret ID is required" }
    require(versionId.isNotBlank()) { "A secret version ID is required" }

    val name = SecretVersionName.of(projectId, secretId, versionId)
    SecretManagerServiceClient.create().use { client ->
        val payload = client.accessSecretVersion(name).payload.data
        return payload.toString(StandardCharsets.UTF_8)
    }
}
