package org.sedaiadesigns.api.lib.projects

import org.sedaiadesigns.api.lib.ProjectDatabase

interface RenderCatalogSource {
    fun renders(): String
}

class RenderCatalog : RenderCatalogSource {
    override fun renders(): String = ProjectDatabase.dataSource.connection.use { connection ->
        connection.isReadOnly = true
        connection.prepareStatement("SELECT data::text FROM render_catalog").use { statement ->
            statement.executeQuery().use { result ->
                check(result.next()) { "Render catalog is empty" }
                result.getString(1)
            }
        }
    }
}
