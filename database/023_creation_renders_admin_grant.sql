-- The admin render editor reads and writes creation_renders through the admin API role,
-- and reads the public view like the other catalogs (020_admin_api_role.sql).
GRANT SELECT, INSERT, UPDATE, DELETE ON creation_renders TO sedaia_admin_api;
GRANT SELECT ON creation_render_catalog TO sedaia_admin_api;
