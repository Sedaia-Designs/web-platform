// Production's migration ledger: the files production has applied, by name and SHA-256, which
// their files must keep matching. A file counts as applied only once it is listed here; add it in
// the same change that records it reaching production. migrations.test.mjs checks the files against
// it, and pending-migrations.mjs (run by CI before deploying the API) lists the files past it.

/** @type {[name: string, sha256: string][]} */
export const productionLedger = [
    [
        '001_content_documents.sql',
        'ed90a3c0337662db62ff4a38d2dc2b72d80a229ce2189737143c0893bb2e3630',
    ],
    [
        '002_project_catalog.sql',
        '6a3722db349c6e6bc44904b3a43dbec47e787ef9bc149621d05bf1f5e01e2c00',
    ],
    [
        '004_sacr_catalog.sql',
        '69f620478c3e06446cf8054278b6b9788000e5d8b0700342feddf82c6f560484',
    ],
    [
        '005_sacr_catalog_seed.sql',
        'efa068dbfdf481434c7f03fc75a0ff1dd2e202461b4d2d5665679c53e200fae6',
    ],
    [
        '006_blender_development_catalog.sql',
        'ae3363deab9654897338e93675770bcaa111e043ecabb5d34244d395e07bad85',
    ],
    [
        '007_blender_development_catalog_seed.sql',
        'dc2035da27ae3ec3b9e6a74c96608be0657eb5eb9e678d4391b0f63f98f4b4e9',
    ],
    [
        '008_render_catalog.sql',
        'd3d13c1736089c30cb29072ce6d448584041f2ecc20472f16e466a769b93dc77',
    ],
    [
        '009_render_catalog_proof.sql',
        '4e8d3074937dd1f3508d8c1a6e6fd8afe46b22c343f0d2fa504e5c398abe1e9f',
    ],
    [
        '010_render_catalog_seed.sql',
        '69c6d9dd94c1d9da0334b63fa57c914566aa0da0a3529d04a74b08a7b64023d6',
    ],
    [
        '011_sacr_catalog_build_key.sql',
        '53977064e458a0883b625fcd40f113d68b5c38aa517b616b77f5793a5a881cf5',
    ],
    [
        '012_sacr_build_order.sql',
        '2c56c4392e10a8ef24d926de250b363935a28bc631c5632a7c4b492edf3ece9b',
    ],
    [
        '013_project_catalog_cdn_paths.sql',
        '8378400b001801d2a451a152b4660963741b9cb56047a2866a6048e48bd91f39',
    ],
    [
        '014_render_catalog_view.sql',
        '4461f37239854fcd7096d6f17a6eb648b3f831a59d43813b49eb2b71ac03b26f',
    ],
    [
        '015_retire_unused_project_tables.sql',
        'de0f290b84f8c83537c79ab3dd5f4a677cf2050cb0bc1a5b01a77b7fc61237c6',
    ],
    // Applied to production on 2026-12-28.
    [
        '016_admin_panel.sql',
        'c3a2aeaf70e284ef2186cd9939ce7175ea703bec607fba67f1613b0cee165ae0',
    ],
];
