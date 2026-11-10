package org.sedaiadesigns.api.v1.lib.projects

import io.ktor.openapi.JsonSchema
import kotlinx.serialization.Serializable
import org.sedaiadesigns.api.v1.lib.CATALOG_CACHE_TTL
import org.sedaiadesigns.api.lib.CachedValue
import org.sedaiadesigns.api.v1.lib.ProjectDatabase
import org.sedaiadesigns.api.v1.lib.catalogJson

/** One published render, as built by the `render_catalog` database view. */
@Serializable
@JsonSchema.Description("One render in the portfolio gallery.")
data class RenderCatalogEntry(
    @JsonSchema.Description("URL-safe identifier; also the last segment of basePath.")
    val slug: String,
    @JsonSchema.Description("Title shown in the gallery.")
    val displayName: String,
    @JsonSchema.Format("date")
    val publishDate: String,
    @JsonSchema.Description(
        "Folder of the render on the asset CDN, relative to `https://assets.sedaia-designs.org/creations`. " +
            "Starts with the publish year and ends with a slash, e.g. `/2020/renders/andreas-actavious/`.",
    )
    val basePath: String,
    @JsonSchema.Description("File name of the full-resolution image inside basePath.")
    val originalImage: String,
    @JsonSchema.Description("basePath joined with originalImage.")
    val imagePath: String,
    val description: String,
    val tags: List<String>,
    @JsonSchema.Description("When the image was uploaded.")
    @JsonSchema.Format("date-time")
    val uploadTimestamp: String,
    @JsonSchema.Description("Lowercase hex SHA-256 of the original image.")
    @JsonSchema.Pattern("^[0-9a-f]{64}$")
    val contentHash: String,
)

/** Supplies the render catalog for the portfolio API. */
interface RenderCatalogSource {
    /** Returns every render, newest publish date first. */
    suspend fun renders(): List<RenderCatalogEntry>
}

/** Reads the render catalog from the project database, cached for [CATALOG_CACHE_TTL]. */
class RenderCatalog : RenderCatalogSource {
    private val cache = CachedValue(CATALOG_CACHE_TTL, ::load)

    /**
     * Returns the renders stored in the first row of `render_catalog`.
     *
     * @throws IllegalStateException if the catalog has no rows.
     */
    override suspend fun renders(): List<RenderCatalogEntry> = cache.get()

    private fun load(): List<RenderCatalogEntry> = ProjectDatabase.dataSource.connection.use { connection ->
        connection.isReadOnly = true
        connection.prepareStatement("SELECT data::text FROM render_catalog").use { statement ->
            statement.executeQuery().use { result ->
                check(result.next()) { "Render catalog is empty" }
                catalogJson.decodeFromString<List<RenderCatalogEntry>>(result.getString(1))
            }
        }
    }
}
