-- Product-specific tables for add-on builds and separate tables for other legacy project JSON files.
-- Published locations are managed in the database and are never reset by an import.

CREATE TABLE IF NOT EXISTS project_blender_development_artifacts (
    addon_key TEXT NOT NULL,
    branch_key TEXT NOT NULL,
    version_key TEXT NOT NULL,
    build_key TEXT NOT NULL,
    addon_order INTEGER NOT NULL,
    branch_order INTEGER NOT NULL,
    version_order INTEGER NOT NULL,
    build_order INTEGER NOT NULL,
    addon_data JSONB NOT NULL,
    branch_data JSONB NOT NULL,
    version_data JSONB NOT NULL,
    build_data JSONB NOT NULL,
    source_artifact_path TEXT,
    published_artifact_path TEXT,
    source_sha256 CHAR(64) NOT NULL,
    imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (addon_key, branch_key, version_key, build_key)
);

CREATE TABLE IF NOT EXISTS project_sakura_rig_interface_artifacts (
    addon_key TEXT NOT NULL,
    branch_key TEXT NOT NULL,
    version_key TEXT NOT NULL,
    build_key TEXT NOT NULL,
    addon_order INTEGER NOT NULL,
    branch_order INTEGER NOT NULL,
    version_order INTEGER NOT NULL,
    build_order INTEGER NOT NULL,
    addon_data JSONB NOT NULL,
    branch_data JSONB NOT NULL,
    version_data JSONB NOT NULL,
    build_data JSONB NOT NULL,
    source_artifact_path TEXT,
    published_artifact_path TEXT,
    source_sha256 CHAR(64) NOT NULL,
    imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (addon_key, branch_key, version_key, build_key)
);

CREATE TABLE IF NOT EXISTS project_code_cards (
    card_key TEXT PRIMARY KEY,
    display_order INTEGER NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    source_image_path TEXT NOT NULL,
    published_image_path TEXT,
    image_width INTEGER NOT NULL,
    image_height INTEGER NOT NULL,
    image_description TEXT NOT NULL,
    image_alt TEXT NOT NULL,
    image_fit TEXT NOT NULL,
    link_path TEXT NOT NULL,
    source_sha256 CHAR(64) NOT NULL,
    imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS project_renders (
    render_key TEXT PRIMARY KEY,
    display_order INTEGER NOT NULL,
    name TEXT NOT NULL,
    source_image_path TEXT NOT NULL,
    published_image_path TEXT,
    image_width INTEGER NOT NULL,
    image_height INTEGER NOT NULL,
    description TEXT NOT NULL,
    tags JSONB NOT NULL CHECK (jsonb_typeof(tags) = 'array'),
    link_path TEXT NOT NULL,
    rendered_on DATE NOT NULL,
    image_fit TEXT NOT NULL,
    source_sha256 CHAR(64) NOT NULL,
    imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS project_sacr_artifacts (
    rig_key TEXT NOT NULL,
    branch_key TEXT NOT NULL,
    version_key TEXT NOT NULL,
    build_key TEXT NOT NULL,
    branch_order INTEGER NOT NULL,
    version_order INTEGER NOT NULL,
    build_order INTEGER NOT NULL,
    rig_data JSONB NOT NULL,
    branch_data JSONB NOT NULL,
    version_data JSONB NOT NULL,
    build_data JSONB NOT NULL,
    source_artifact_path TEXT,
    published_artifact_path TEXT,
    source_sha256 CHAR(64) NOT NULL,
    imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (rig_key, branch_key, version_key, build_key)
);
