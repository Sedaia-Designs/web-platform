-- The least-privilege role behind the HYPERDRIVE_ADMIN binding. In production, create
-- sedaia_admin_api in the Neon console (Roles -> New role) before applying this, so Neon
-- generates its password and it never appears in the repository. Elsewhere (the local dev
-- database, a production copy) the role is created here without a login.
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'sedaia_admin_api') THEN
        CREATE ROLE sedaia_admin_api NOLOGIN;
    END IF;
END
$$;

-- The admin schema: sign-in, sessions, storage grants and the audit log.
GRANT USAGE ON SCHEMA admin TO sedaia_admin_api;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA admin TO sedaia_admin_api;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA admin TO sedaia_admin_api;
-- The audit log is append-only.
REVOKE UPDATE, DELETE ON admin.audit_log FROM sedaia_admin_api;
-- Admin tables and sequences created later by the same owner get the same grants.
ALTER DEFAULT PRIVILEGES IN SCHEMA admin
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO sedaia_admin_api;
ALTER DEFAULT PRIVILEGES IN SCHEMA admin
    GRANT USAGE ON SEQUENCES TO sedaia_admin_api;

-- The catalogs: editable tables, plus read-only branches and the public views.
GRANT USAGE ON SCHEMA public TO sedaia_admin_api;
GRANT SELECT, INSERT, UPDATE, DELETE ON
    project_renders, sacr_releases, sacr_artifacts, blender_development_artifacts
    TO sedaia_admin_api;
GRANT SELECT ON
    sacr_branches, blender_development_branches,
    render_catalog, sacr_download_catalog, blender_development_download_catalog
    TO sedaia_admin_api;
