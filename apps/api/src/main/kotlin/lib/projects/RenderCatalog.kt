package org.sedaiadesigns.api.lib.projects

import org.sedaiadesigns.api.lib.CATALOG_CACHE_TTL
import org.sedaiadesigns.api.lib.CachedValue
import org.sedaiadesigns.api.lib.ProjectDatabase

/** Supplies the render catalog as JSON text for the portfolio API. */
interface RenderCatalogSource {
    /** Returns the render catalog as JSON text. */
    suspend fun renders(): String
}

/** Reads the render catalog from the project database, cached for [CATALOG_CACHE_TTL]. */
class RenderCatalog : RenderCatalogSource {
    private val cache = CachedValue(CATALOG_CACHE_TTL, ::load)

    /**
     * Returns the JSON text stored in the first row of `render_catalog`.
     *
     * @throws IllegalStateException if the catalog has no rows.
     */
    override suspend fun renders(): String = cache.get()

    private fun load(): String = ProjectDatabase.dataSource.connection.use { connection ->
        connection.isReadOnly = true
        // Cast the database value to text so it can be returned directly as JSON.
        connection.prepareStatement("SELECT data::text FROM render_catalog").use { statement ->
            statement.executeQuery().use { result ->
                check(result.next()) { "Render catalog is empty" }
                result.getString(1)
            }
        }
    }
}
