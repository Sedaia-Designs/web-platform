-- Fresh catalog baseline generated from the disposable PostgreSQL 16 rehearsal.
CREATE TABLE public.blender_development_artifacts (
    branch_key text NOT NULL,
    major_key text NOT NULL,
    version text NOT NULL,
    release_date date,
    size_label text,
    notes text,
    license_name text,
    file_name text NOT NULL,
    cdn_path text NOT NULL,
    size_bytes bigint NOT NULL,
    sha256 character(64) NOT NULL,
    display_order integer NOT NULL,
    CONSTRAINT blender_development_artifacts_cdn_prefix_check CHECK ((cdn_path ~~ (((('jetbrains/blender-pycharm/'::text || branch_key) || '/'::text) || major_key) || '/%'::text))),
    CONSTRAINT blender_development_artifacts_check CHECK ((((branch_key = 'beta'::text) AND ("left"(major_key, 1) = 'B'::text)) OR ((branch_key = 'canary'::text) AND ("left"(major_key, 1) = 'C'::text)))),
    CONSTRAINT blender_development_artifacts_major_key_check CHECK ((major_key ~ '^[BC][0-9]+$'::text)),
    CONSTRAINT blender_development_artifacts_sha256_check CHECK ((sha256 ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT blender_development_artifacts_size_bytes_check CHECK ((size_bytes > 0))
);



CREATE TABLE public.blender_development_branches (
    branch_key text NOT NULL,
    description text NOT NULL,
    display_order smallint NOT NULL,
    CONSTRAINT blender_development_branches_branch_key_check CHECK ((branch_key = ANY (ARRAY['beta'::text, 'canary'::text])))
);



CREATE VIEW public.blender_development_download_catalog AS
 SELECT jsonb_build_object('name', 'Blender Development', 'branches', COALESCE(jsonb_object_agg(branch_key, COALESCE(( SELECT jsonb_object_agg(m.major_key, COALESCE(( SELECT jsonb_agg(jsonb_build_object('version', a.version, 'fileName', a.file_name, 'path', a.cdn_path, 'date', to_char((a.release_date)::timestamp with time zone, 'MM/DD/YYYY'::text), 'size', a.size_label, 'sizeBytes', a.size_bytes, 'sha256', a.sha256, 'notes', a.notes, 'license', a.license_name, 'branch', a.branch_key, 'major', a.major_key) ORDER BY a.display_order) AS jsonb_agg
                   FROM public.blender_development_artifacts a
                  WHERE ((a.branch_key = b.branch_key) AND (a.major_key = m.major_key))), '[]'::jsonb)) AS jsonb_object_agg
           FROM ( SELECT DISTINCT blender_development_artifacts.major_key
                   FROM public.blender_development_artifacts
                  WHERE (blender_development_artifacts.branch_key = b.branch_key)) m), '{}'::jsonb) ORDER BY display_order), '{}'::jsonb)) AS data
   FROM public.blender_development_branches b;



CREATE TABLE public.content_documents (
    document_key text NOT NULL,
    document_type text NOT NULL,
    json_content jsonb,
    text_content text,
    source_sha256 character(64) NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT content_documents_document_type_check CHECK ((document_type = ANY (ARRAY['json'::text, 'markdown'::text]))),
    CONSTRAINT content_documents_payload_check CHECK ((((document_type = 'json'::text) AND (json_content IS NOT NULL) AND (text_content IS NULL)) OR ((document_type = 'markdown'::text) AND (text_content IS NOT NULL) AND (json_content IS NULL))))
);



CREATE TABLE public.project_renders (
    slug text NOT NULL,
    display_name text NOT NULL,
    publish_date date NOT NULL,
    base_path text NOT NULL,
    original_image text NOT NULL,
    description text NOT NULL,
    tags jsonb NOT NULL,
    upload_timestamp timestamp with time zone NOT NULL,
    content_hash character(64) NOT NULL,
    CONSTRAINT project_renders_base_path_format CHECK ((base_path ~ '^/[0-9]{4}/([a-z0-9]+(-[a-z0-9]+)*/)*$'::text)),
    CONSTRAINT project_renders_content_hash_format CHECK ((content_hash ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT project_renders_original_image_format CHECK ((original_image ~ '^[a-z0-9]+(-[a-z0-9]+)*\.[a-z0-9]+$'::text)),
    CONSTRAINT project_renders_path_slug CHECK ((split_part(TRIM(TRAILING '/'::text FROM base_path), '/'::text, array_length(string_to_array(TRIM(TRAILING '/'::text FROM base_path), '/'::text), 1)) = slug)),
    CONSTRAINT project_renders_path_year CHECK ((split_part(base_path, '/'::text, 2) = (EXTRACT(year FROM publish_date))::text)),
    CONSTRAINT project_renders_slug_format CHECK ((slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text)),
    CONSTRAINT project_renders_tags_check CHECK ((jsonb_typeof(tags) = 'array'::text))
);



CREATE TABLE public.project_sakura_rig_interface_artifacts (
    addon_key text NOT NULL,
    branch_key text NOT NULL,
    version_key text NOT NULL,
    build_key text NOT NULL,
    addon_order integer NOT NULL,
    branch_order integer NOT NULL,
    version_order integer NOT NULL,
    build_order integer NOT NULL,
    addon_data jsonb NOT NULL,
    branch_data jsonb NOT NULL,
    version_data jsonb NOT NULL,
    build_data jsonb NOT NULL,
    source_artifact_path text,
    published_artifact_path text,
    source_sha256 character(64) NOT NULL,
    imported_at timestamp with time zone DEFAULT now() NOT NULL
);



CREATE VIEW public.render_catalog AS
 SELECT COALESCE(jsonb_agg(jsonb_build_object('slug', slug, 'displayName', display_name, 'publishDate', publish_date, 'basePath', base_path, 'originalImage', original_image, 'imagePath', (base_path || original_image), 'description', description, 'tags', tags, 'uploadTimestamp', upload_timestamp, 'contentHash', content_hash) ORDER BY publish_date DESC, slug), '[]'::jsonb) AS data
   FROM public.project_renders r;



CREATE TABLE public.sacr_artifacts (
    branch_key text NOT NULL,
    version text NOT NULL,
    build_key text NOT NULL,
    label text NOT NULL,
    notes text,
    file_name text NOT NULL,
    cdn_path text NOT NULL,
    size_bytes bigint NOT NULL,
    sha256 character(64) NOT NULL,
    display_order integer NOT NULL,
    CONSTRAINT sacr_artifacts_cdn_prefix_check CHECK ((cdn_path ~~ 'blender/sakura-character-rig/%'::text)),
    CONSTRAINT sacr_artifacts_check CHECK ((file_name = split_part(cdn_path, '/'::text, array_length(string_to_array(cdn_path, '/'::text), 1)))),
    CONSTRAINT sacr_artifacts_sha256_check CHECK ((sha256 ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT sacr_artifacts_size_bytes_check CHECK ((size_bytes > 0))
);



CREATE TABLE public.sacr_branches (
    branch_key text NOT NULL,
    description text NOT NULL,
    display_order smallint NOT NULL,
    CONSTRAINT sacr_branches_branch_key_check CHECK ((branch_key = ANY (ARRAY['release'::text, 'beta'::text, 'canary'::text])))
);



CREATE TABLE public.sacr_releases (
    branch_key text NOT NULL,
    version text NOT NULL,
    product_name text DEFAULT 'Sakura Character Rig'::text NOT NULL,
    release_date date,
    blender_version text,
    blender_version_basis text,
    changelog_ref text,
    changelog jsonb,
    display_order integer NOT NULL,
    CONSTRAINT sacr_releases_blender_version_basis_check CHECK ((blender_version_basis = ANY (ARRAY['stated'::text, 'current at release'::text]))),
    CONSTRAINT sacr_releases_check CHECK (((blender_version IS NULL) = (blender_version_basis IS NULL)))
);



CREATE VIEW public.sacr_download_catalog AS
 SELECT jsonb_build_object('name', 'Sakura Character Rig', 'software', 'Blender', 'branches', COALESCE(jsonb_object_agg(branch_key, jsonb_build_object('description', description, 'versions', COALESCE(( SELECT jsonb_agg(jsonb_build_object('version', r.version, 'date', r.release_date, 'blenderVersion', r.blender_version, 'blenderVersionBasis', r.blender_version_basis, 'changelogRef', r.changelog_ref, 'changelog', r.changelog, 'builds', COALESCE(( SELECT jsonb_agg(jsonb_build_object('buildKey', a.build_key, 'label', a.label, 'fileName', a.file_name, 'path', a.cdn_path, 'sizeBytes', a.size_bytes, 'sha256', a.sha256, 'notes', a.notes) ORDER BY
                        CASE lower(a.build_key)
                            WHEN 'pack'::text THEN 0
                            WHEN 'standard'::text THEN 1
                            WHEN 'default'::text THEN 1
                            WHEN 'lite'::text THEN 2
                            ELSE 3
                        END, a.display_order) AS jsonb_agg
                   FROM public.sacr_artifacts a
                  WHERE ((a.branch_key = r.branch_key) AND (a.version = r.version))), '[]'::jsonb)) ORDER BY r.display_order) AS jsonb_agg
           FROM public.sacr_releases r
          WHERE (r.branch_key = b.branch_key)), '[]'::jsonb)) ORDER BY display_order), '{}'::jsonb)) AS data
   FROM public.sacr_branches b;



INSERT INTO public.blender_development_artifacts (branch_key, major_key, version, release_date, size_label, notes, license_name, file_name, cdn_path, size_bytes, sha256, display_order) VALUES
	('beta', 'B1', '1.0.0-beta.3', '2026-08-16', '3.5 MB', 'Beta 3 completes the V1 runtime-authentication gate and strengthens release readiness across managed installations, IDE compatibility, and contributor validation. Runtime commands, setup messages, and early failure reports now share an authenticated protocol with bounded, validated request handling.', 'GNU/GPL V3', 'BlenderPythonDevelopment-1.0.0-beta.3.zip', 'jetbrains/blender-pycharm/beta/B1/BlenderPythonDevelopment-1.0.0-beta.3.zip', 3671925, '6aa9772cf701b2d75843b9f9824663c20aeb8d71c6d2bd6d32ab5c53db37acbc', 0),
	('canary', 'C0', '0.10.0-SNAPSHOT', '2026-07-23', '3.18 MB', 'This pre-release refines configuration state synchronization and the Project Blender Manager experience, restores cached installations at startup, and fixes recursive editor updates and stale managed-installation paths.', 'GNU/GPL V3', 'BlenderPythonDevelopment-0.10.0-SNAPSHOT.zip', 'jetbrains/blender-pycharm/canary/C0/BlenderPythonDevelopment-0.10.0-SNAPSHOT.zip', 3184574, '32ecd584a4f04736d83811bce3d4cf6c44e2969cbdd644b5aab97d7da8cb4716', 0),
	('canary', 'C0', '0.9.0-SNAPSHOT', '2026-07-22', '3.17 MB', 'This pre-release adds online Blender release discovery and managed Blender installations, allowing compatible versions to be refreshed, installed, and removed directly from the plugin settings.', 'GNU/GPL V3', 'BlenderPythonDevelopment-0.9.0-SNAPSHOT.zip', 'jetbrains/blender-pycharm/canary/C0/BlenderPythonDevelopment-0.9.0-SNAPSHOT.zip', 3166992, 'c7c4fa46abe88c4137bce95cddb25646e32afdcfded097a43483322a654676dd', 1),
	('canary', 'C0', '0.8.1-SNAPSHOT', '2026-07-22', '3.07 MB', 'This patch release makes repository-synced Blender extension launches reliably switch from stale source or symlink module names to the extension ID declared in blender_manifest.toml.', 'GNU/GPL V3', 'BlenderPythonDevelopment-0.8.1-SNAPSHOT.zip', 'jetbrains/blender-pycharm/canary/C0/BlenderPythonDevelopment-0.8.1-SNAPSHOT.zip', 3072885, 'f9eb386e5298f523c6ef8a948fa8d0cfd913a92996b334d42cde12b595a274d9', 2),
	('canary', 'C0', '0.8.0-SNAPSHOT', '2026-07-20', '3.07 MB', 'This pre-release builds on 0.7.0 with structured Blender extension metadata handling, expanded runtime diagnostics, a simplified runtime source layout, and a repeatable Codeberg release workflow.', 'GNU/GPL V3', 'BlenderPythonDevelopment-0.8.0-SNAPSHOT.zip', 'jetbrains/blender-pycharm/canary/C0/BlenderPythonDevelopment-0.8.0-SNAPSHOT.zip', 3072751, '55a09837b91943342c82cf78d55d038c034e2ede0956a0f375796d60d66285b8', 3),
	('canary', 'C0', '0.7.0-SNAPSHOT', '2026-07-19', '4.71 MB', 'This pre-release is a substantial PyCharm-focused rewrite with a native project wizard, installation discovery, Blender Run and Debug configurations, runtime tooling, version-matched API stubs, and expanded project settings.', 'GNU/GPL V3', 'BlenderPythonDevelopment-0.7.0-SNAPSHOT.zip', 'jetbrains/blender-pycharm/canary/C0/BlenderPythonDevelopment-0.7.0-SNAPSHOT.zip', 4714489, '6d0d03f7cf916445e8d8e528e3dffa6199bb380d9bae685d6a6e89880874b411', 4),
	('canary', 'C0', '0.6.0-SNAPSHOT', '2026-04-26', '3.8 MB', 'Blender Development for PyCharm 0.6.0 significantly strengthens the foundation of the plugin. The move to uv, the improved project setup tools, the safer execution flow, and the extensive threading and process fixes make this release faster, more predictable, and better suited for real-world Blender extension development across Windows, macOS, and Linux.', 'GNU/GPL V3', 'BlenderPythonDevelopment-0.6.0-SNAPSHOT.zip', 'jetbrains/blender-pycharm/canary/C0/BlenderPythonDevelopment-0.6.0-SNAPSHOT.zip', 3812257, 'c37742d0391a14f354bfcf26cff931ef22eb357a2cc767fe900c51d3a6e94e09', 5),
	('canary', 'C0', '0.5.0-SNAPSHOT', '2026-03-15', '3.54 MB', 'V0.5.0 Snapshot refines the Linter Setup, removes the automated Interpreter Configuration, Reorganizes the UI, and adds support for Blender 5.1.', 'GNU/GPL V3', 'BlenderPythonDevelopment-0.5.0-SNAPSHOT.zip', 'jetbrains/blender-pycharm/canary/C0/BlenderPythonDevelopment-0.5.0-SNAPSHOT.zip', 3714455, '9f032161557c34ca58daad0b17ce0d85f897a77c2395550d8bdc8f32bd237830', 6),
	('canary', 'C0', '0.4.0-SNAPSHOT', '2026-03-15', '3.54 MB', 'V0.4.0 Snapshot introduces integrated linter setup with fake-bpy-module, automated Python interpreter configuration, and significant improvements to the Blender downloader and UI management.', 'GNU/GPL V3', 'BlenderPythonDevelopment-0.4.0-SNAPSHOT.zip', 'jetbrains/blender-pycharm/canary/C0/BlenderPythonDevelopment-0.4.0-SNAPSHOT.zip', 3711069, '40f09513f1b641f82398b20ac9180b44ac53cc0b76984edcaf964264001c6bb7', 7),
	('canary', 'C0', '0.3.0-SNAPSHOT', '2026-03-08', '3.52 MB', 'V0.3.0 improves on feature stability while adding Blender Status Bar widget, multi-source folder support, and full internationalization for 11 languages.', 'GNU/GPL V3', 'BlenderPythonDevelopment-0.3.0-SNAPSHOT.zip', 'jetbrains/blender-pycharm/canary/C0/BlenderPythonDevelopment-0.3.0-SNAPSHOT.zip', 3688151, '3764fe851a030ea50846811e09a09799e36d9375dd856a0088c40c922d7aab8f', 8),
	('canary', 'C0', '0.2.0-SNAPSHOT', '2026-03-02', '3.85 MB', 'V0.2.0 introduces a real-time status bar widget, a specialized project type for extensions, and cross-platform detection improvements.', 'GNU/GPL V3', 'BlenderPythonDevelopment-0.2.0-SNAPSHOT.zip', 'jetbrains/blender-pycharm/canary/C0/BlenderPythonDevelopment-0.2.0-SNAPSHOT.zip', 3667114, '8eab7a82d8754d86b9279fab6812cdc4d298739557d9ad5bf62b5225a500320f', 9),
	('canary', 'C0', '0.1.0-SNAPSHOT', '2026-02-28', '3.44 MB', 'Initial Release of the Blender Development Plugin, featuring basic support for sandboxing, version management, and hot-reloading.', 'GNU/GPL V3', 'BlenderPythonDevelopment-0.1.0-SNAPSHOT.zip', 'jetbrains/blender-pycharm/canary/C0/BlenderPythonDevelopment-0.1.0-SNAPSHOT.zip', 3617149, '0d4de9b335d8f507528f9304241c18775e4aee01fc5269c2719aa7005f5e6ee0', 10);



INSERT INTO public.blender_development_branches (branch_key, description, display_order) VALUES
	('beta', 'Beta builds', 0),
	('canary', 'Canary builds', 1);






INSERT INTO public.project_renders (slug, display_name, publish_date, base_path, original_image, description, tags, upload_timestamp, content_hash) VALUES
	('sherese-camping-with-friends', 'Cherese Camping with Friends', '2026-10-06', '/2026/sherese-camping-with-friends/', 'sherese-camping-with-friends-watermarked.png', 'A render featuring my Friend''s OC sitting their her friends around a campfire in the Taiga', '["minecraft", "camping", "taiga"]', '2026-10-06 23:08:00+00', '09a308e64730024018a106e5625a3bf3ba9b872a798fcd8e9671226e1b4824d4'),
	('gabriella', 'Gabriella', '2019-10-01', '/2019/renders/gabriella/', 'gabriella.avif', 'Fanart Character Render of Gabriella, a humanoid feline from the game "Project Feline" by Raymond Cripps', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', 'a6b2746428fa92f67f9b58a3de13a60c02c44394462b80ff6f544f544f2058b3'),
	('ainya', 'Ainya', '2020-05-01', '/2020/renders/ainya/', 'ainya.avif', 'Fanart render of Ainya, a mermaid OC originally drawn by the twitter user BinOfTrash.', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', 'e9b98bc41fa30aa11949889888fd8ea7dc4eef01f3f649ab2dea72f46f2dfcca'),
	('amias-bridge', 'Amias Bridge', '2020-08-01', '/2020/renders/amias-bridge/', 'amias-bridge.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', 'baa61ef5efd2fd3395035bfdd5c186ce145dea9d085442738b0322b22adc4d48'),
	('andreas-actavious', 'Andreas Actavious', '2020-01-01', '/2020/renders/andreas-actavious/', 'andreas-actavious.avif', 'Character Model of Andreas Actavious.', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '2d0fd04516a5284c5a64e6d6d9a1ab459c09a347bd805c73089190a373279b74'),
	('flame-guardian-original', 'Flame Guardian Original', '2020-03-01', '/2020/renders/flame-guardian-original/', 'flame-guardian-original.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', 'f726ec5c64ff5e9f3fe651f9becf8175def700f85f6271011d684b8e762afd1e'),
	('flame-guardian-updated', 'Flame Guardian Updated', '2020-03-01', '/2020/renders/flame-guardian-updated/', 'flame-guardian-updated.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '24f9abfdf081453dd58d489371755cd5908416dbcf477b0a18b5dd9c2b2e81bb'),
	('kirito-and-asuna', 'Kirito And Asuna', '2020-02-01', '/2020/renders/kirito-and-asuna/', 'kirito-and-asuna.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '63cf3e0cade57d37bc3220da93514c19b290ebe16f11c8263b45035fc0c144cc'),
	('mermaid-sakura', 'Mermaid Sakura', '2020-07-01', '/2020/renders/mermaid-sakura/', 'mermaid-sakura.avif', 'Character Model of a Mermaid Sakura in Land Form.', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '21ec5c8bd4df195f87dc43f564170cd78824a75c4bb3cb613d1c9983d15ea111'),
	('mermaid-sakura-solo', 'Mermaid Sakura Solo', '2020-07-01', '/2020/renders/mermaid-sakura-solo/', 'mermaid-sakura-solo.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '4340fbc9423e111802a4b415b0b14113bf9ed458e3be64a88ac0e473cd87c6b7'),
	('mermaid-sakura-with-child', 'Mermaid Sakura With Child', '2020-07-01', '/2020/renders/mermaid-sakura-with-child/', 'mermaid-sakura-with-child.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '88ebebf7b96ecbb9e7d6b59ec04b9594ed7e3a09dbf4a818a7cfe45e35866805'),
	('naia', 'Naia', '2020-06-01', '/2020/renders/naia/', 'naia.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', 'aad11292eace6c4981be2372dc2f48378936b635ed12fa88c97a5acc391753b0'),
	('naia-birthday', 'Naia Birthday', '2020-07-01', '/2020/renders/naia-birthday/', 'naia-birthday.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', 'b09ae111a8272d055c94efc23afec59ae5516b4825ede2ba9612baee234e5068'),
	('niika-and-lucan-vs-zombies', 'Niika And Lucan Vs Zombies', '2020-01-01', '/2020/renders/niika-and-lucan-vs-zombies/', 'niika-and-lucan-vs-zombies.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '8650b6c5831c349d46c4b66788f8e88c124da339a3f2e6dc7b92998a2394dcea'),
	('old-sow-mod-team', 'Old Sow Mod Team', '2020-10-01', '/2020/renders/old-sow-mod-team/', 'old-sow-mod-team.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '6e1327ff1c4f0d439b0fdafd1c76d6c13b42b68b6144f27b02315b0f39148948'),
	('saki-and-azzy-christmas', 'Saki And Azzy Christmas', '2020-11-01', '/2020/renders/saki-and-azzy-christmas/', 'saki-and-azzy-christmas.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '5f3dc3b57b491f0fd6727b6b1cadd04f656f3ee295848fca8807afb64299e2c4'),
	('saku-and-az-cave-tour', 'Saku And Az Cave Tour', '2020-10-01', '/2020/renders/saku-and-az-cave-tour/', 'saku-and-az-cave-tour.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', 'dbf4db234f08efe19893eca31934dd4aac3dbc93fea9498d7b544a1605484215'),
	('sakura', 'Sakura', '2020-03-01', '/2020/renders/sakura/', 'sakura.avif', '3D Avatar Render of Sakura wearing a HD Outfit by BinOfTrash and Silver Deer Entertainment (Formerly Alpha Studios)', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', 'b7c4241f1db223380e636e46c3f6a3cbcf08a8d377fd04effb01430f7bf47c83'),
	('sakura-and-co', 'Sakura And Co', '2020-04-01', '/2020/renders/sakura-and-co/', 'sakura-and-co.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', 'f5933a31c7d13672d1bc11180fdb01c3fbac85579203431fd5669863fb567ef7'),
	('sakura-demon', 'Sakura Demon', '2020-12-01', '/2020/renders/sakura-demon/', 'sakura-demon.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '242c3ace8b181c4b4cbf3b28439675a9e3e8e3f09f714f7e477e31ceef9b5604'),
	('sakura-dragon-egg-discovery', 'Sakura Dragon Egg Discovery Dec2020', '2020-12-01', '/2020/renders/sakura-dragon-egg-discovery/', 'sakura-dragon-egg-discovery.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '1f09bd2106f4133fa4ed28e080582bc6b0de4fde02ae5a5a0c7ff8e55d9ea1c7'),
	('sakura-frozen', 'Sakura Frozen', '2020-06-01', '/2020/renders/sakura-frozen/', 'sakura-frozen.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '45d1cd810a4ba74796aa46cbb180ba1add237089eee2293ffeb282da98137b54'),
	('sakura-grieving', 'Sakura Grieving', '2020-04-01', '/2020/renders/sakura-grieving/', 'sakura-grieving.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '2ac5f28dfc4ff6d0dbf77964ed1229a249c433b2223f3854a321573e3712e0f2'),
	('sakura-horror-forest', 'Sakura Horror Forest', '2020-08-01', '/2020/renders/sakura-horror-forest/', 'sakura-horror-forest.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', 'd15f36a0fc431a56fe715444d9ceba054eaa6d47f6d3032a03971173b33370a5'),
	('sakura-sword-school', 'Sakura Sword School', '2020-06-01', '/2020/renders/sakura-sword-school/', 'sakura-sword-school.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', 'b3e6a4e5b972a52f157639732b81bb233ed94852e6d83c157146e797fa949bcb'),
	('sakura-treehouse', 'Sakura Treehouse', '2020-01-01', '/2020/renders/sakura-treehouse/', 'sakura-treehouse.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', 'ed804f6f389a3444b5677ba12bd9d62b1d4b9df40307402e09d9c53f1d529148'),
	('sakura-voltaris', 'Sakura Voltaris', '2020-07-01', '/2020/renders/sakura-voltaris/', 'sakura-voltaris.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', 'da6305af7f3f353c2af6a99cfede09cde5b8bc9c01a55614796d9d63fec8fcf3'),
	('sakura-yuko', 'Sakura Yuko', '2020-08-01', '/2020/renders/sakura-yuko/', 'sakura-yuko.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '32c28012cc11ff9c22c7dde0ca60fb8582b686505201c8e31f5dc9486d613c17'),
	('sedaia-family', 'Sedaia Family', '2020-04-01', '/2020/renders/sedaia-family/', 'sedaia-family.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '0101d6a72d0c1d8fa178d8f06f1d83ac0805950abd8f782f4fb392c943f9761a'),
	('tavern-set', 'Tavern Set', '2020-04-01', '/2020/renders/tavern-set/', 'tavern-set.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', 'f80950c5d64136ba8e8e49b691cfdc20dfb8b885290ac3c301bdd797bd06c344'),
	('tygren-vs-thalleous', 'Tygren Vs Thalleous', '2020-01-01', '/2020/renders/tygren-vs-thalleous/', 'tygren-vs-thalleous.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', 'bd8fd86b00dac00474e231b8356c219832a7f4a1602292dce93514ad07c82b49'),
	('zophiekat', 'Zophiekat', '2020-03-01', '/2020/renders/zophiekat/', 'zophiekat.avif', 'Fanart Character Model of Zophiekat, a prominant 3D Artist and creator of the Neokat Rig.', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '324f05a672bc75f18f2fb6bb370d4e9b3220508445c5841cf193c96007d60cea'),
	('azura-birthday', 'Azura Birthday', '2021-07-01', '/2021/renders/azura-birthday/', 'azura-birthday.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '1b68ebc8592e058402970472f868dffe651d221e84e351fff4b86243f56a114d'),
	('jon-and-jen-running', 'Jon And Jen Running', '2021-09-01', '/2021/renders/jon-and-jen-running/', 'jon-and-jen-running.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '2c00b59d0e55da69d294ae84ffe1aabaeb512c9800135d87c7291fe92b20837c'),
	('saki-and-asuka-etheria-meetup', 'Saki And Asuka Etheria Meetup', '2021-03-01', '/2021/renders/saki-and-asuka-etheria-meetup/', 'saki-and-asuka-etheria-meetup.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '41d9c41a511f9773456b13b8ca35969d5549c4d735017a8efc0ad5c10374299f'),
	('sakura-aid', 'Sakura Aid', '2021-09-01', '/2021/renders/sakura-aid/', 'sakura-aid.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '1de9fffcf81ff90e89fa2c1949fc61150e4209bd553c1ba22706007e010fc015'),
	('sakura-injured', 'Sakura Injured', '2021-06-01', '/2021/renders/sakura-injured/', 'sakura-injured.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '8e47c3ac4005b74c685822bf22500e00d31d938d0be94ccc47ab03f0ff62f543'),
	('tanya-azura-family', 'Tanya Azura Family', '2021-05-01', '/2021/renders/tanya-azura-family/', 'tanya-azura-family.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', 'fe4012931cb531dff917726d70a96c7a244810a93f41e662810585ee7f29060f'),
	('jen-birthday', 'Jen Birthday', '2022-07-01', '/2022/renders/jen-birthday/', 'jen-birthday.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '539c8f1b8e00022243f0490d7c14dd5826669edebcefd649e2f12da06bcc7878'),
	('knight-jennifer', 'Knight Jennifer', '2022-01-01', '/2022/renders/knight-jennifer/', 'knight-jennifer.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '53cc4f3a96d6efa40eaf675bc8b34ab58849e4101f3a3463029319113c1990ce'),
	('ruined-shrine', 'Ruined Shrine', '2022-03-01', '/2022/renders/ruined-shrine/', 'ruined-shrine.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '2aee9013095e7e4a9cc382c2c84d3bdef00cecee5aae83f4b9b5a0af39241302'),
	('sakura-forest-hike', 'Sakura Forest Hike', '2022-05-01', '/2022/renders/sakura-forest-hike/', 'sakura-forest-hike.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', 'af960b140ef1baa8ce329078452ecec5378f0b6be57f3b510fdfb71065a14729'),
	('sakura-frozen-v2', 'Sakura Frozen V2', '2022-04-01', '/2022/renders/sakura-frozen-v2/', 'sakura-frozen-v2.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '88d60df99849872d1115f5a953867c4ea754b0d84bb56478bb3a99e4a591dc49'),
	('sakura-pride', 'Sakura Pride', '2022-06-01', '/2022/renders/sakura-pride/', 'sakura-pride.avif', 'Celebration of Sakura''s Pride in June of 2022.', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '6cdc129c29f96aa9d6e4d2446709d6865ba899bf6f0e04c786f676304bf0dba0'),
	('enchanting-room', 'Enchanting Room', '2023-10-01', '/2023/renders/enchanting-room/', 'enchanting-room.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', 'd201454779fb3ed72357ac1bda61b5c871fac86541f91c5964a3897c5ef9c542'),
	('eve-and-gez', 'Eve And Gez', '2023-07-01', '/2023/renders/eve-and-gez/', 'eve-and-gez.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', 'f7240beb31de20525e0ee494be18fc072703531e1c39ed1bf74c3045d547e072'),
	('portal-unfinished', 'Portal Unfinished', '2023-11-01', '/2023/renders/portal-unfinished/', 'portal-unfinished.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '196a410bc1d4f81f1fefbc7864bf3944e19d20f1c0204341c2be10314871cd7c'),
	('sakura-blacksmith', 'Sakura Blacksmith', '2023-03-01', '/2023/renders/sakura-blacksmith/', 'sakura-blacksmith.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '71721774860ae5d8f8156dda522a3a1d3b571a64e2829a814edb91e150d9fd55'),
	('sakura-couch', 'Sakura Couch', '2023-09-01', '/2023/renders/sakura-couch/', 'sakura-couch.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '4825462328c384187207ef60e3a300e7f4aab8a7154365512a9fc220ac88643b'),
	('sakura-office', 'Sakura Office', '2023-09-01', '/2023/renders/sakura-office/', 'sakura-office.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', 'fb33d3106fb869e1ff97894b5585c4c9e774e7f5bbbde5c2dae78103fec18798'),
	('nino-cyberheist', 'Nino Cyberheist', '2024-06-01', '/2024/renders/nino-cyberheist/', 'nino-cyberheist.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '8b7fd421c2e12feedbfc2c371ed987aa22653150f342be4075f151a14b8c82d4'),
	('sakura-atm9', 'Sakura Atm9', '2024-07-01', '/2024/renders/sakura-atm9/', 'sakura-atm9.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '7c679a7ff00cae248a4f5993e22d6136b53d17f5edfa160a043bf6b6a6828228'),
	('sakura-sunset', 'Sakura Sunset', '2024-10-01', '/2024/renders/sakura-sunset/', 'sakura-sunset.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '3f01dc6812006faed5aebf657193c49978120a4df703753e19da9afcc9184f2c'),
	('birthday-overlook', 'Birthday Overlook', '2025-07-01', '/2025/renders/birthday-overlook/', 'birthday-overlook.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '3c1df4ee9513772a481cdf17222389d298fbd00db6971e31e768a9d9a7abdc33'),
	('frozen-phoenix', 'Frozen Phoenix May2025', '2025-05-01', '/2025/renders/frozen-phoenix/', 'frozen-phoenix.avif', 'Depicts a scene where a humanoid, phoenix feline hybrid is encased in a magical, frozen prison where she''s been kept for millenia where she was forgotten and abandoned, until a group of soldiers from the Frostborne army come to her rescue, finally freeing the poor woman.', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '73ba1a0b4441015da0b99b490266a5251f41d122fd41cce64025740d4509b147'),
	('nether-honeymoon', 'Nether Honeymoon', '2025-10-01', '/2025/renders/nether-honeymoon/', 'nether-honeymoon.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '20da52ff6b3440054dbbbacc704bf6b3f42718e8a828a4be48707750a5587d10'),
	('sakura-helsor', 'Sakura Helsor April2025', '2025-04-01', '/2025/renders/sakura-helsor/', 'sakura-helsor.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', '3bfabcca9ce525a39af9c336fe1b657a5fab8f09e4e07c372f09e314df129109'),
	('hylian-sakura-in-rito', 'Hylian Sakura In Rito', '2026-07-06', '/2026/renders/hylian-sakura-in-rito/', 'hylian-sakura-in-rito.avif', '', '["minecraft", "blender"]', '2026-10-04 16:40:00+00', 'ca7af3c10e8fa66d99fb6bbbc0d388f7dadaa8bf94de5e2e7ab785882b77f991');






INSERT INTO public.sacr_artifacts (branch_key, version, build_key, label, notes, file_name, cdn_path, size_bytes, sha256, display_order) VALUES
	('release', 'R7.4.1', 'Lite', 'Lite', 'Lite build of the rig', 'SACR.R7.4.1-Lite.zip', 'blender/sakura-character-rig/release/R7/7.4.1/SACR.R7.4.1-Lite.zip', 529850, '8287cb2fabf9dcc0be8e277a5b8d0efa816a6dce6499f81c8b2b785912819eb1', 0),
	('release', 'R7.4.1', 'Pack', 'Packaged', 'Contains multiple rig builds', 'SACR.R7.4.1-Pack.zip', 'blender/sakura-character-rig/release/R7/7.4.1/SACR.R7.4.1-Pack.zip', 1067350, '90c54515f97342ce583dcd5996781df82e2d4d24e64087619f6d027f69ec7af9', 1),
	('release', 'R7.4.1', 'Standard', 'Standard', 'Standard build of the rig', 'SACR.R7.4.1-Standard.zip', 'blender/sakura-character-rig/release/R7/7.4.1/SACR.R7.4.1-Standard.zip', 1044757, 'e0c3baae9a1338951f04b9e83734841f57dba6181ba26707f5aca3af326c2684', 2),
	('release', 'R7.4.0', 'Lite', 'Lite', 'Lite build of the rig', 'SACR.R7.4.0-Lite.zip', 'blender/sakura-character-rig/release/R7/7.4.0/SACR.R7.4.0-Lite.zip', 527576, '9f219ce2e6ce294f453b86a70781e32f62b3533dbf2d73ed18da1cafe2f1a73f', 0),
	('release', 'R7.4.0', 'Pack', 'Packaged', 'Contains multiple rig builds', 'SACR.R7.4.0-Pack.zip', 'blender/sakura-character-rig/release/R7/7.4.0/SACR.R7.4.0-Pack.zip', 1061123, 'b5135dc019e7a68187075494417c1b2d00e4f32b7f8e2ae62b1120cc2b6d9916', 1),
	('release', 'R7.4.0', 'Standard', 'Standard', 'Standard build of the rig', 'SACR.R7.4.0-Standard.zip', 'blender/sakura-character-rig/release/R7/7.4.0/SACR.R7.4.0-Standard.zip', 1038530, '06e0c57a48b0e42c8081b53040ce10097c28be16d7e362e6dc02f2c26cb19a04', 2),
	('release', 'R7.3.0', 'Lite', 'Lite', 'Lite build of the rig', 'SACR.R7.3.0-Lite.zip', 'blender/sakura-character-rig/release/R7/7.3.0/SACR.R7.3.0-Lite.zip', 475248, '118c1471db59faa6cc22d85e3a85a16d161401d0bfd0a13117bbb68a73c299c5', 0),
	('release', 'R7.3.0', 'Pack', 'Packaged', 'Contains multiple rig builds', 'SACR.R7.3.0-Pack.zip', 'blender/sakura-character-rig/release/R7/7.3.0/SACR.R7.3.0-Pack.zip', 1014720, 'c6bc541a1cc244e3c64598378bbd30cf8b1ec0b435f59279556847c386b655e7', 1),
	('release', 'R7.3.0', 'Standard', 'Standard', 'Standard build of the rig', 'SACR.R7.3.0-Standard.zip', 'blender/sakura-character-rig/release/R7/7.3.0/SACR.R7.3.0-Standard.zip', 992127, '58acbfa0ad3fff885957b89495880e363d12de13624dd4bf5b937fef04616270', 2),
	('release', 'R7.2.1', 'Lite', 'Lite', 'Lite build of the rig', 'SACR.R7.2.1-Lite.zip', 'blender/sakura-character-rig/release/R7/7.2.1/SACR.R7.2.1-Lite.zip', 416494, 'feed342930f6b3b93d5728520983f87532828b4557b3301c782a31f7eb8671ed', 0),
	('release', 'R7.2.1', 'Pack', 'Packaged', 'Contains multiple rig builds', 'SACR.R7.2.1-Pack.zip', 'blender/sakura-character-rig/release/R7/7.2.1/SACR.R7.2.1-Pack.zip', 980110, 'bda7c9d14d1edefbfec4662fcd51833f2696f76306c412878d0de18df00d6731', 1),
	('release', 'R7.2.1', 'Standard', 'Standard', 'Standard build of the rig', 'SACR.R7.2.1-Standard.zip', 'blender/sakura-character-rig/release/R7/7.2.1/SACR.R7.2.1-Standard.zip', 957517, '50b254479486fb5ec2d3c72ed422fcdef4e1c1075d3ea10047c2d46c807ae55f', 2),
	('release', 'R7.2.1', 'Styled', 'Styled', NULL, 'SACR.R7.2.1-Styled.zip', 'blender/sakura-character-rig/release/R7/7.2.1/SACR.R7.2.1-Styled.zip', 966145, '9c64f8c73e569bd6e297efd84ee31f0c63af44c14357ad15a9b44fba61de91d0', 3),
	('release', 'R7.2.0', 'Lite', 'Lite', 'Lite build of the rig', 'SACR.R7.2.0-Lite.zip', 'blender/sakura-character-rig/release/R7/7.2.0/SACR.R7.2.0-Lite.zip', 394216, '089bef6cb22081f5ce936aa65dbfc3dc9dfd2d5f701c83c077d767213e4f9311', 0),
	('release', 'R7.2.0', 'Pack', 'Packaged', 'Contains multiple rig builds', 'SACR.R7.2.0-Pack.zip', 'blender/sakura-character-rig/release/R7/7.2.0/SACR.R7.2.0-Pack.zip', 960873, '5acf35ea7b95fd6af7a5fda65a1ae379f37734f30ee8c1bd2ca87132f5ed3ed3', 1),
	('release', 'R7.2.0', 'Standard', 'Standard', 'Standard build of the rig', 'SACR.R7.2.0-Standard.zip', 'blender/sakura-character-rig/release/R7/7.2.0/SACR.R7.2.0-Standard.zip', 938280, '7ea56f874c12fdd726fb20f91f37d2df2ea91ec24e4bd57836b5e0838d96b5f1', 2),
	('release', 'R7.1.1', 'Lite', 'Lite', 'Lite build of the rig', 'SACR.R7.1.1-Lite.zip', 'blender/sakura-character-rig/release/R7/7.1.1/SACR.R7.1.1-Lite.zip', 679293, '7f1173c37f9b5cb37a81e61ff6ab9e64d233d8321595cb5cf11ca6c73a028310', 0),
	('release', 'R7.1.1', 'default', 'Standard', NULL, 'SACR.R7.1.1.zip', 'blender/sakura-character-rig/release/R7/7.1.1/SACR.R7.1.1.zip', 947057, '97003c6a5250f28df5b56853373b58bb5920ac4e0147218fef45c5c49e1ae187', 1),
	('release', 'R7.1.0', 'Lite', 'Lite', 'Lite build of the rig', 'SACR.R7.1.0-Lite.zip', 'blender/sakura-character-rig/release/R7/7.1.0/SACR.R7.1.0-Lite.zip', 675321, '161cfffdfc2588f9d440e004479e00e070e3caeae79490b169ef7fefa6f61ff0', 0),
	('release', 'R7.1.0', 'default', 'Standard', NULL, 'SACR.R7.1.0.zip', 'blender/sakura-character-rig/release/R7/7.1.0/SACR.R7.1.0.zip', 954928, '11ddda01873b800ad3aa06b338eae0bf9a3f3d24cd70a44f89161684ffdee905', 1),
	('release', 'R7.0.0', 'Lite', 'Lite', 'Lite build of the rig', 'SACR.R7.0.0-Lite.zip', 'blender/sakura-character-rig/release/R7/7.0.0/SACR.R7.0.0-Lite.zip', 684058, 'a32d40509d7bd3786061353de0f76eaf1bfe9a3eddcde1680e9c14df3ea0dd6f', 0),
	('release', 'R7.0.0', 'default', 'Standard', NULL, 'SACR.R7.0.0.zip', 'blender/sakura-character-rig/release/R7/7.0.0/SACR.R7.0.0.zip', 1137336, '5baab42b0f710ca59acdf6c343c686180b97c69ccdfbad8cee2f70e36e50d433', 1),
	('release', 'R6.1.0', 'default', 'Standard', NULL, 'SACR.R6.1.0.zip', 'blender/sakura-character-rig/release/R6/6.1.0/SACR.R6.1.0.zip', 835029, '3014c21780c7e9d02f5f9fcc9516db547a24f6a623e48212591e8e42b012d7a9', 0),
	('release', 'R6.0.0', 'default', 'Standard', NULL, 'SACR.R6.0.0.zip', 'blender/sakura-character-rig/release/R6/6.0.0/SACR.R6.0.0.zip', 1003789, 'f0e97c9e3908c376e4bf1868298ab72642f3c97fc82fac3a9b7fb48a2116f459', 0),
	('release', 'R5.2.0', 'default', 'Standard', NULL, 'SACR.R5.2.0.zip', 'blender/sakura-character-rig/release/R5/5.2.0/SACR.R5.2.0.zip', 975365, '516212ca08ac7ea04d7f209169cc2e1630484807cfdac0b8a115840fa852b617', 0),
	('release', 'R5.0.0', 'default', 'Standard', NULL, 'SACR.R5.0.0.zip', 'blender/sakura-character-rig/release/R5/5.0.0/SACR.R5.0.0.zip', 801151, '21af04319125626f23203d45d05594d6025f173756d78a1ce12757ea968f7926', 0),
	('release', 'R4.2.0', 'Ardoni', 'Ardoni', NULL, 'SACR.R4.2.0-Ardoni.zip', 'blender/sakura-character-rig/release/R4/4.2.0/SACR.R4.2.0-Ardoni.zip', 2701180, '236f00330c702dda670ad6056052aeef314c065ca421f84ee69c35661b31f5c9', 0),
	('release', 'R4.2.0', 'default', 'Standard', NULL, 'SACR.R4.2.0.zip', 'blender/sakura-character-rig/release/R4/4.2.0/SACR.R4.2.0.zip', 2690456, '6e645a5eb672007892b29f8dceb3cca552d42b4062d97e9236b4a0fabd74bbc7', 1),
	('release', 'R4.1.2', 'Lite', 'Lite', 'Lite build of the rig', 'SACR.R4.1.2-Lite.zip', 'blender/sakura-character-rig/release/R4/4.1.2/SACR.R4.1.2-Lite.zip', 1623722, '01511348600381dd85f084ccf5ef2282fe1ecfd5e14180c7704ad376ee59c76f', 0),
	('release', 'R4.1.2', 'default', 'Standard', NULL, 'SACR.R4.1.2.zip', 'blender/sakura-character-rig/release/R4/4.1.2/SACR.R4.1.2.zip', 1888102, '5d0947c23d2b122a9c68fa5ab8ecfe5ad959a7d788feb1f9870c4739c008dd6d', 1),
	('release', 'R4.1.1', 'Lite', 'Lite', 'Lite build of the rig', 'SACR.R4.1.1-Lite.zip', 'blender/sakura-character-rig/release/R4/4.1.1/SACR.R4.1.1-Lite.zip', 574547, '44e4f8ed4686090b4c0d1e57ca0259841e4d25939236f6948af9a429f01a80f2', 0),
	('release', 'R4.1.1', 'default', 'Standard', NULL, 'SACR.R4.1.1.zip', 'blender/sakura-character-rig/release/R4/4.1.1/SACR.R4.1.1.zip', 724389, '2f7592a48adcc705d5c5426f94d099d999a66c52b6bd2ae2191c14a7e2893143', 1),
	('release', 'R4.1.0', 'Extrude', 'Extrude', NULL, 'SACR.R4.1.0-Extrude.zip', 'blender/sakura-character-rig/release/R4/4.1.0/SACR.R4.1.0-Extrude.zip', 598759, '9dbaf83f0beec3429f4aa1d3f6a6390784d59d5d6760561ec94e17789963c505', 0),
	('release', 'R4.1.0', 'Legacy', 'Legacy', NULL, 'SACR.R4.1.0-Legacy.zip', 'blender/sakura-character-rig/release/R4/4.1.0/SACR.R4.1.0-Legacy.zip', 417832, '5ceb9cc6568689ba7d5463621754d3f9b13b5c72da92c55d4173933e5173e2ae', 1),
	('release', 'R4.1.0', 'Standard', 'Standard', 'Standard build of the rig', 'SACR.R4.1.0-Standard.zip', 'blender/sakura-character-rig/release/R4/4.1.0/SACR.R4.1.0-Standard.zip', 442642, 'c0c0bc3170167ef5ef6673a18bf5e2e2a1f3d829ee5bfaced3f31d94212a8f7b', 2),
	('release', 'R4.0.0', 'Extrude', 'Extrude', NULL, 'SACR.R4.0.0-Extrude.zip', 'blender/sakura-character-rig/release/R4/4.0.0/SACR.R4.0.0-Extrude.zip', 592807, 'd56d66deebc3ca6c69a3b469a22268ad9e194718021b2936645d4826dc18725d', 0),
	('release', 'R4.0.0', 'Standard', 'Standard', 'Standard build of the rig', 'SACR.R4.0.0-Standard.zip', 'blender/sakura-character-rig/release/R4/4.0.0/SACR.R4.0.0-Standard.zip', 447940, 'a9b1dea1e05d200bf781116a98eda611e08be37e3b6415b49987e41c323295f3', 1),
	('release', 'R3.0.0', 'Extrude', 'Extrude', NULL, 'SACR.R3.0.0-Extrude.zip', 'blender/sakura-character-rig/release/R3/3.0.0/SACR.R3.0.0-Extrude.zip', 602475, 'ffd6a094f80039464dfe338d236b20bc4ff707be60ee7b40b3ffcc9652379b8f', 0),
	('release', 'R3.0.0', 'Standard', 'Standard', 'Standard build of the rig', 'SACR.R3.0.0-Standard.zip', 'blender/sakura-character-rig/release/R3/3.0.0/SACR.R3.0.0-Standard.zip', 407684, '74f98a7eca790733b6b5b643fa4f946f90f08078d6955f795484e333dda04998', 1),
	('release', 'R2.0.0', 'Extrude', 'Extrude', NULL, 'SACR.R2.0.0-Extrude.zip', 'blender/sakura-character-rig/release/R2/2.0.0/SACR.R2.0.0-Extrude.zip', 621559, 'f797accb29b82f57b136091ff475c3fd35aab13bba3e5ecbeb00090749edab51', 0),
	('release', 'R2.0.0', 'default', 'Standard', NULL, 'SACR.R2.0.0.zip', 'blender/sakura-character-rig/release/R2/2.0.0/SACR.R2.0.0.zip', 417664, 'f94a5d7247e5805ddb0d1dc8906646cc1f669f23be89645a6ad40f2f080d84db', 1),
	('release', 'R1.1.0', 'default', 'Standard', NULL, 'SACR.R1.1.0.zip', 'blender/sakura-character-rig/release/R1/1.1.0/SACR.R1.1.0.zip', 2399767, '8695d34db5903d4ce97d62d93536d6b3cb33de6dd1503371495913861868f4ca', 0),
	('release', 'R1.0.0', 'Extrude', 'Extrude', NULL, 'SACR.R1.0.0-Extrude.zip', 'blender/sakura-character-rig/release/R1/1.0.0/SACR.R1.0.0-Extrude.zip', 2579446, '15f24d4fd0617d01961f052b0e5efd97f44c69dc20ff22f8d036123cb585f833', 0),
	('release', 'R1.0.0', 'default', 'Standard', NULL, 'SACR.R1.0.0.zip', 'blender/sakura-character-rig/release/R1/1.0.0/SACR.R1.0.0.zip', 1295246, 'b17cd2856137dc72e0f016f6d7f7aee7510b7cdde9123bb77cebcd7ccb471a21', 1),
	('release', 'R0.1.5', 'default', 'Standard', NULL, 'SAMR.R0.1.5.zip', 'blender/sakura-character-rig/release/R0/0.1.5/SAMR.R0.1.5.zip', 156831, '18fe50ba6ccce7d2a4814ccc0e3d9b9d36a12fca2298f6521735a6dd0999cae0', 0),
	('release', 'R0.1.0', 'default', 'Standard', NULL, 'SAMR.R0.1.0.zip', 'blender/sakura-character-rig/release/R0/0.1.0/SAMR.R0.1.0.zip', 131047, '77ac9557847ea7f22602315dc58acd14d4b136706a1a88376a9f6b6eff818ba2', 0),
	('beta', 'B7.5.0', 'RC1', 'Release Candidate 1', NULL, 'SACR.B7.5.0-RC1.zip', 'blender/sakura-character-rig/beta/B7/7.5.0/SACR.B7.5.0-RC1.zip', 1086121, '032d0853ec5a5730ad294e740a27859ef1666cb9261330e8f1cad79c090e899d', 0),
	('beta', 'B7.5.0', 'RC2', 'Release Candidate 2', NULL, 'SACR.B7.5.0-RC2.zip', 'blender/sakura-character-rig/beta/B7/7.5.0/SACR.B7.5.0-RC2.zip', 1108007, '253e3e763140ff1ee28e01eaa0621a3ab884c4b10b93fe358e82738f9ad47692', 1),
	('beta', 'B7.5.0', 'RC3', 'Release Candidate 3', NULL, 'SACR.B7.5.0-RC3.zip', 'blender/sakura-character-rig/beta/B7/7.5.0/SACR.B7.5.0-RC3.zip', 1070199, '8ee36f9919e7aefccd6820fe169433261d6db26f8884140ebe99c5d6963226ab', 2),
	('beta', 'B7.0.0', 'RC1', 'Release Candidate 1', NULL, 'SACR.B7.0.0-RC1.zip', 'blender/sakura-character-rig/beta/B7/7.0.0/SACR.B7.0.0-RC1.zip', 1108326, '1e51e488d87081f38f74fb53a3d512b516fb9a4cee9303486dc2fcc79815d5a5', 0),
	('beta', 'B6.0.0', 'B01', 'Beta 01', NULL, 'SACR.B6.0.0-B01.zip', 'blender/sakura-character-rig/beta/B6/6.0.0/SACR.B6.0.0-B01.zip', 1012043, '6457ef840186e02980d6025ebb96542a5eebb70dc802fa0cf3ae96f2902b50c7', 0),
	('beta', 'B5.2.0', 'B03', 'Beta 03', NULL, 'SACR.B5.2.0-B03.zip', 'blender/sakura-character-rig/beta/B5/5.2.0/SACR.B5.2.0-B03.zip', 962220, 'e05556829d404dc4ce26c896a794bc73c2abb4be9b5e9326d13ccd067d47f31b', 0),
	('beta', 'B5.2.0', 'B04', 'Beta 04', NULL, 'SACR.B5.2.0-B04.zip', 'blender/sakura-character-rig/beta/B5/5.2.0/SACR.B5.2.0-B04.zip', 961129, '6f4d6be1701b822cbaf02fae89f1ed78990299ccc9dfc58321a152ada8d9c75f', 1),
	('beta', 'B5.2.0', 'B05', 'Beta 05', NULL, 'SACR.B5.2.0-B05.zip', 'blender/sakura-character-rig/beta/B5/5.2.0/SACR.B5.2.0-B05.zip', 976509, 'f5130d5869e9c9fa3c9ff437e64e86b8737b396295d2c2d9c0a5feb63fc69ad7', 2),
	('beta', 'B4.0.0', 'B01', 'Beta 01', NULL, 'SACR.B4.0.0-B01.zip', 'blender/sakura-character-rig/beta/B4/4.0.0/SACR.B4.0.0-B01.zip', 467041, 'ecb93b635c5d3f3bce791d456127bc721029fdd1919e1eb0a6aa5bb368e3f6a1', 0),
	('beta', 'B3.0.0', 'RC1', 'Release Candidate 1', NULL, 'SACR.B3.0.0-RC1.zip', 'blender/sakura-character-rig/beta/B3/3.0.0/SACR.B3.0.0-RC1.zip', 407959, 'daddd5b04d89b6353fbdb0c8558a7324d2e66e922a8df168f4703f00111f938d', 0),
	('beta', 'B3.0.0', 'RC2', 'Release Candidate 2', NULL, 'SACR.B3.0.0-RC2.zip', 'blender/sakura-character-rig/beta/B3/3.0.0/SACR.B3.0.0-RC2.zip', 413441, '4dd9ae061361b9d86b3d72fcf3ad4f78d6d09a33a06b3ff147487659d1dcae05', 1),
	('canary', 'C7.2.0', 'C01', 'Canary 01', NULL, 'SACR.C7.2.0-C01.zip', 'blender/sakura-character-rig/canary/C7/7.2.0/SACR.C7.2.0-C01.zip', 958305, 'f0bedd9e9909721441d83c077f616ee90d9acd0402ac15952f209b92cf3a12a3', 0),
	('canary', 'C7.2.0', 'C02', 'Canary 02', NULL, 'SACR.C7.2.0-C02.zip', 'blender/sakura-character-rig/canary/C7/7.2.0/SACR.C7.2.0-C02.zip', 913918, '1e98e4f9c4fa1a4cebbf138d0cf06fd6e5a80380940ba10ad6bdc2a9fa184641', 1),
	('canary', 'C7.1.0', 'C01', 'Canary 01', NULL, 'SACR.C7.1.0-C01.zip', 'blender/sakura-character-rig/canary/C7/7.1.0/SACR.C7.1.0-C01.zip', 1111901, '2e52915ffe88416aa6839149b7b555b129985d079677582c744e2cad5e148dc1', 0),
	('canary', 'C7.1.0', 'C02', 'Canary 02', NULL, 'SACR.C7.1.0-C02.zip', 'blender/sakura-character-rig/canary/C7/7.1.0/SACR.C7.1.0-C02.zip', 1119640, '781a5b0aa0014de7493c26d6996d87e939d5093dd17687400b40132b266b97d1', 1),
	('canary', 'C7.0.0', 'C01', 'Canary 01', NULL, 'SACR.C7.0.0-C01.zip', 'blender/sakura-character-rig/canary/C7/7.0.0/SACR.C7.0.0-C01.zip', 887770, '1634019afc17037aa0b2f68048837e630aef3986dd58fcbd3d00b24dc7918814', 0),
	('canary', 'C7.0.0', 'C02', 'Canary 02', NULL, 'SACR.C7.0.0-C02.zip', 'blender/sakura-character-rig/canary/C7/7.0.0/SACR.C7.0.0-C02.zip', 1146250, 'e264fcda5a8562c6b8dea518ed9160dea5200573d497ac8566525206e0003328', 1),
	('canary', 'C7.0.0', 'C03', 'Canary 03', NULL, 'SACR.C7.0.0-C03.zip', 'blender/sakura-character-rig/canary/C7/7.0.0/SACR.C7.0.0-C03.zip', 1114108, '5e12b57c505809b35c7b12cbcf9d72890da68b75d49f72a137b398ee415a356d', 2),
	('canary', 'C7.0.0', 'C04', 'Canary 04', NULL, 'SACR.C7.0.0-C04.zip', 'blender/sakura-character-rig/canary/C7/7.0.0/SACR.C7.0.0-C04.zip', 1150845, '159cd62a2c2562173f635d1424d1a67729cbb2d7ea6666e5df95f40583cbe40e', 3),
	('canary', 'C7.0.0', 'C05', 'Canary 05', NULL, 'SACR.C7.0.0-C05.zip', 'blender/sakura-character-rig/canary/C7/7.0.0/SACR.C7.0.0-C05.zip', 1029478, '3b243c3c3a15e48a03e7bc167091785252bfbf5905afc6f80e657256b0ee40fa', 4),
	('canary', 'C6.0.0', 'C01', 'Canary 01', NULL, 'SACR.C6.0.0-C01.zip', 'blender/sakura-character-rig/canary/C6/6.0.0/SACR.C6.0.0-C01.zip', 1022714, '1253a9d7f1d75545d2af5978faa9c94e9dd8fefb7847c1972f3e937b62ad6d8c', 0),
	('canary', 'C6.0.0', 'C02', 'Canary 02', NULL, 'SACR.C6.0.0-C02.zip', 'blender/sakura-character-rig/canary/C6/6.0.0/SACR.C6.0.0-C02.zip', 1027457, '1b036fc5de6a1715e971ec1c3d594073a510fd0c447bca18bd297248aa017c21', 1),
	('canary', 'C6.0.0', 'C03', 'Canary 03', NULL, 'SACR.C6.0.0-C03.zip', 'blender/sakura-character-rig/canary/C6/6.0.0/SACR.C6.0.0-C03.zip', 1025608, 'c7be933f17f1ae6e4e2d9fecb500ba2072a6db5340529a6394aeac2d8652ec1f', 2),
	('canary', 'C5.2.0', 'C00', 'Canary 00', NULL, 'SACR.C5.2.0-C00.zip', 'blender/sakura-character-rig/canary/C5/5.2.0/SACR.C5.2.0-C00.zip', 816001, 'db78c8fc5ed73746b4e0708a2967a54403bf23736e31b4944dd1e6b8c6431c5e', 0),
	('canary', 'C5.2.0', 'C01', 'Canary 01', NULL, 'SACR.C5.2.0-C01.zip', 'blender/sakura-character-rig/canary/C5/5.2.0/SACR.C5.2.0-C01.zip', 807966, 'd16450f610d997cb174d25833e9e192e8b5f6b7135270c5f0e9bb65e48f9602f', 1),
	('canary', 'C5.2.0', 'C02', 'Canary 02', NULL, 'SACR.C5.2.0-C02.zip', 'blender/sakura-character-rig/canary/C5/5.2.0/SACR.C5.2.0-C02.zip', 843886, '57e5933661cfbccbf6db7b9b0cf0c320e25b7cf1f4d1d6ba4d9b3df321e4067d', 2),
	('canary', 'C5.2.0', 'C03', 'Canary 03', NULL, 'SACR.C5.2.0-C03.zip', 'blender/sakura-character-rig/canary/C5/5.2.0/SACR.C5.2.0-C03.zip', 857545, '3f68305372da8dc0e8e05e39e579c2f73484130d1fa33c4f07ae70bcdc4e6173', 3),
	('canary', 'C5.2.0', 'C04', 'Canary 04', NULL, 'SACR.C5.2.0-C04.zip', 'blender/sakura-character-rig/canary/C5/5.2.0/SACR.C5.2.0-C04.zip', 950405, '8ef4ed275bd3165ecf3495e1885b7a75f0003cca1cd7258ee0f4b2573504a855', 4),
	('canary', 'C5.0.0', 'C01', 'Canary 01', NULL, 'SACR.C5.0.0-C01.zip', 'blender/sakura-character-rig/canary/C5/5.0.0/SACR.C5.0.0-C01.zip', 801013, '0ea16662370b9a698f27c4bbc3e0283215dd0fb06f8d49dbae9cb9aa43d92b6c', 0),
	('canary', 'C5.0.0', 'C02', 'Canary 02', NULL, 'SACR.C5.0.0-C02.zip', 'blender/sakura-character-rig/canary/C5/5.0.0/SACR.C5.0.0-C02.zip', 784094, '3106230bfdae96a5cd03f9aa604804d2f8d2d0f78bad6850a7e3402ac3bc585c', 1),
	('canary', 'C5.0.0', 'C03', 'Canary 03', NULL, 'SACR.C5.0.0-C03.zip', 'blender/sakura-character-rig/canary/C5/5.0.0/SACR.C5.0.0-C03.zip', 789423, '23be486864283d919624a55de8d2ae5cd691b1558a715e0ea7234285835d657b', 2),
	('canary', 'C5.0.0', 'C04', 'Canary 04', NULL, 'SACR.C5.0.0-C04.zip', 'blender/sakura-character-rig/canary/C5/5.0.0/SACR.C5.0.0-C04.zip', 799280, 'e511a2cdb4c6c97f066e5e303bd9d44ee22d6e06e99e07064e799d1a429eb4f1', 3),
	('canary', 'C5.0.0', 'C05', 'Canary 05', NULL, 'SACR.C5.0.0-C05.zip', 'blender/sakura-character-rig/canary/C5/5.0.0/SACR.C5.0.0-C05.zip', 801889, '8e85644dcc49df07c5855c23253ed6370a6a32898e29c47e755c1a6d87a10234', 4),
	('canary', 'C4.1.0', 'C01-Development', 'Canary 01-Development Development', NULL, 'SACR.C4.1.0-C01-Development.zip', 'blender/sakura-character-rig/canary/C4/4.1.0/SACR.C4.1.0-C01-Development.zip', 457985, '7eb4ba538fc8e29dd38a3e27186587b2a2723fbe28399f8a2157a242529f4350', 0),
	('canary', 'C4.0.0', 'C01-Development', 'Canary 01-Development Development', NULL, 'SACR.C4.0.0-C01-Development.zip', 'blender/sakura-character-rig/canary/C4/4.0.0/SACR.C4.0.0-C01-Development.zip', 451102, '1de8d93d227a486e212d40c1b8a92fda1be3c5c941ae6da3108bf54ec0b4da59', 0),
	('canary', 'C4.0.0', 'C01', 'Canary 01', NULL, 'SACR.C4.0.0-C01.zip', 'blender/sakura-character-rig/canary/C4/4.0.0/SACR.C4.0.0-C01.zip', 447211, '399695da9719c17e7ea716a7b9e07904adac3e49e85a6746eafb97950c95ede7', 1),
	('canary', 'C4.0.0', 'C02', 'Canary 02', NULL, 'SACR.C4.0.0-C02.zip', 'blender/sakura-character-rig/canary/C4/4.0.0/SACR.C4.0.0-C02.zip', 450153, 'e8887936fcd8e00e88cecdfba87c030cfec400aefe6a43a693653de9eb7143f3', 2),
	('canary', 'C4.0.0', 'C03', 'Canary 03', NULL, 'SACR.C4.0.0-C03.zip', 'blender/sakura-character-rig/canary/C4/4.0.0/SACR.C4.0.0-C03.zip', 445395, 'db8de544d1e2e7846ded87c31a096b81bb96eafb3e62af7b3b8e0ca28860751a', 3),
	('canary', 'C3.0.0', 'C01-Development', 'Canary 01-Development Development', NULL, 'SACR.C3.0.0-C01-Development.zip', 'blender/sakura-character-rig/canary/C3/3.0.0/SACR.C3.0.0-C01-Development.zip', 417457, '2d7f4a7f65af21133e058ed5f38098f4bbbd1aed31a962957dc645385361b81c', 0),
	('canary', 'C3.0.0', 'C01', 'Canary 01', NULL, 'SACR.C3.0.0-C01.zip', 'blender/sakura-character-rig/canary/C3/3.0.0/SACR.C3.0.0-C01.zip', 205768, 'aa4783c780cc6174ed2189ea76e4102e96e7e94f64f3f3425dd3936a1cb5b18a', 1),
	('canary', 'C3.0.0', 'C02', 'Canary 02', NULL, 'SACR.C3.0.0-C02.zip', 'blender/sakura-character-rig/canary/C3/3.0.0/SACR.C3.0.0-C02.zip', 295174, 'ba897cf8ade4aad5f1e4af224f71ca43a3fa2e3201152913e25db77dbb9c5fc2', 2),
	('canary', 'C3.0.0', 'C03', 'Canary 03', NULL, 'SACR.C3.0.0-C03.zip', 'blender/sakura-character-rig/canary/C3/3.0.0/SACR.C3.0.0-C03.zip', 265302, '3f77219f63148bdfe8805b828b7fd9fbb45ed40805cec8ff770f823b1ed57380', 3),
	('canary', 'C3.0.0', 'C04', 'Canary 04', NULL, 'SACR.C3.0.0-C04.zip', 'blender/sakura-character-rig/canary/C3/3.0.0/SACR.C3.0.0-C04.zip', 297495, '086aec71d1fde9451f0ad6a7967afc2ed004f9f67e0cdffeb4e6c98c8b57a6b0', 4);



INSERT INTO public.sacr_branches (branch_key, description, display_order) VALUES
	('release', 'Stable releases', 0),
	('beta', 'Beta builds', 1),
	('canary', 'Canary builds', 2);



INSERT INTO public.sacr_releases (branch_key, version, product_name, release_date, blender_version, blender_version_basis, changelog_ref, changelog, display_order) VALUES
	('release', 'R7.4.1', 'Sakura Character Rig', '2025-12-20', '5.0', 'stated', '7.4.1', '{"Fixed": "- Corrected inverted pupil opacity, where `0` enabled the pupil and `1` caused a blackout.\n- Prevented iris and sclera colors from reverting to white when the emission mask is enabled.\n- Made the Hidden Stuff bone collection hidden by default.", "Lite Rig": "- Removed all objects in the Accessories collection.\n- Simplified mesh geometry.\n- Removed supporting bones for the hair rig.\n- Removed properties and materials associated with removed meshes.\n- Removed eye sparkles and lattices.\n- Removed all bevel and subdivision modifiers.\n- Disabled the face rig by default.\n- Dissolved the Mesh collection.\n- Disabled selection of all meshes."}', 0),
	('release', 'R7.4.0', 'Sakura Character Rig', '2025-12-10', '5.0', 'stated', '7.4.0', '{"Added": "- Added a Skin Utility bone for the new Skin Utility feature, which can download\n  Java Edition player skins.\n- Added a shallow mouth option.", "Changed": "- Updated the rig UI to V2 with a cleaner, more capable script architecture.\n- Simplified Python driver expressions, especially for arms and eyelashes.\n- Updated drivers to integrate more reliably with the UI script.\n- Changed Arm Style and Arm Type from integer properties to an enum.\n- Moved Quick Parent bones into individual bone groups for more granular visibility control.\n- Replaced the SACR Base Shader with a general-purpose Minecraft shader.\n- Updated the iris and sclera shaders to R10.\n- Assigned the correct material to 3x4 armor pauldrons.\n- Gave each armor section its own texture file for add-on compatibility.\n- Made arm bone shapes scale correctly with both slim-arm types.\n- Reverted molar controls to a bone-based system.\n- Changed the default camera resolution to 1920x1080 at 100%.\n- Corrected the arm lattice assignments.\n- Made hidden objects remain hidden when appended.", "Removed": "- Removed Extended Controls custom properties from face bone configurations;\n  these are now controlled by the Python UI and bone groups.\n- Removed obsolete scene custom properties.", "Lite Rig": "- Removed all objects in the Accessories collection.\n- Simplified mesh geometry.\n- Removed supporting bones for the hair rig.\n- Removed properties and materials associated with removed meshes.\n- Removed eye sparkles and lattices.\n- Removed all bevel and subdivision modifiers.\n- Disabled the face rig by default.\n- Dissolved the Mesh collection.\n- Disabled selection of all meshes."}', 1),
	('release', 'R7.3.0', 'Sakura Character Rig', '2025-09-03', '4.5', 'stated', '7.3.0', '{"Changed": "- Reset the rig position.\n- Parented the armor master object to the armature.\n- Changed the `sacr_id` property to `SACR.Rev_7`.\n- Disabled the Properties bone layer by default.", "Removed": "- Removed the `script_format` property."}', 2),
	('release', 'R7.2.1', 'Sakura Character Rig', '2025-08-09', '4.5', 'stated', '7.2.1', '{"Added": "- Added more default workspaces.\n- Added Face Properties text to the Face Properties bone container.\n- Added a new custom property for the armature.", "Fixed": "- Applied the teeth material to the teeth meshes.", "Changed": "- Renamed the scene to match the major version.\n- Made automatic molar and canine adjustment depend on cheek bones instead of jaw movement.\n- Moved molar and canine height and width controls to Mouth custom properties.\n- Updated the eyebrow shader to R4.1 and added a UV Map node for gradient and split-color settings.\n- Updated the iris shader to R9.1.\n  - Moved the Pupil toggle to Pupil Settings.\n  - Renamed the Pupil Color panel to Pupil Settings.\n- Updated the sclera shader to R9.1.", "Removed": "- Removed redundant drivers.\n- Removed obsolete molar and canine adjustment bones and shapes.\n- Removed the redundant Sparkle toggle from Eye properties.\n- Removed the redundant UV map from the eyebrow object.", "Lite Rig": "- Removed all objects in the Accessories collection.\n- Simplified mesh geometry.\n- Removed supporting bones for the hair rig.\n- Removed properties and materials associated with removed meshes.\n- Removed eye sparkles and lattices.\n- Removed all bevel and subdivision modifiers.\n- Disabled the face rig by default.\n- Dissolved the Mesh collection.\n- Disabled selection of all meshes."}', 3),
	('release', 'R7.2.0', 'Sakura Character Rig', '2025-06-05', '4.4', 'stated', '7.2.0', '{"Added": "- Added a 3x3x12 arm mesh option.\n- Restored eye-sparkle objects.\n- Added a driver to the extruded head.\n- Added drivers that hide arm IK locators and pointers when they are inactive.\n- Added a separate Wrist IK Auto-Rotation control.", "Fixed": "- Fixed the right leg IK locator name.\n- Fixed Alex-arm Transform Fix constraints on the shoulder bones.\n- Hid the right arm IK pointer when right arm IK is inactive.\n- Fixed the eyebrow driver, which used Armor Toggle instead of No Face.\n- Fixed UVs on the bottom of the head.", "Changed": "- Renamed the scene to match the major version.\n- Set the default view transform to AgX and Look to Base Contrast.\n- Cleared the default keying set.\n- Changed playback sync from Play Every Frame to Frame Dropping.\n- Organized armature drivers by type.\n- Standardized names for eyelashes, arms, armor, bones, objects, and shape-key groups.\n- Renamed Steve arms to `Arm.4x4.(side)` and Alex arms to `Arm.3x4.(side)`.\n- Moved eyelashes into the Accessories collection.\n- Made arm IK and stretch blend smoothly instead of snapping between states.\n- Improved the arm and leg IK systems.\n  - Adjusted the leg and arm armatures.\n  - Removed IK constraints from upper-arm and upper-leg bones.\n  - Updated IK constraints on forearm and shin bones.\n- Allowed shaped controllers to switch between solid and wireframe display.\n- Recolored arm IK pointer bones to match their limbs.\n- Replaced driver-controlled ankle restrictions with transform constraints.\n- Converted integer custom properties to booleans where applicable.\n- Combined the square and round mouth into one face mesh and bone setup.\n- Increased rendered subdivision levels to 4 for face objects and 2 for torso and arms.\n- Consolidated Smooth by Angle geometry node groups.\n- Updated the Base shader to R4.1.\n- Updated the iris and sclera shaders to R9 with a substantially simplified setup.\n- Updated the eye-sparkle shader so emission is visible only to the camera.", "Removed": "- Removed the Armor prefix from armor object names.\n- Unmarked the Master collection as an asset.\n- Removed the half-pixel downward adjustment from slim-arm transforms.\n- Removed 16 redundant angular ankle bones.\n- Removed duplicate drivers, bone shapes, and add-on custom properties.\n- Removed double-layer emission from the Base shader.\n- Removed shader sparkles because of their performance cost.", "Lite Rig": "- Removed the Accessories collection, hair-rig support bones, eye sparkles, lattices,\n  and all bevel and subdivision modifiers.\n- Simplified mesh geometry and the iris and sclera shaders.\n- Removed pupils from the iris shader.\n- Removed properties and materials associated with removed meshes."}', 4),
	('release', 'R7.1.1', 'Sakura Character Rig', '2024-12-01', NULL, NULL, '7.1.1', '{"Fixed": "- Fixed condensed logic nodes in the sclera and iris materials that broke the\n  sclera gradient and heterochromia."}', 5),
	('release', 'R7.1.0', 'Sakura Character Rig', '2024-11-02', '4.2 LTS', 'stated', '7.1.0', '{"Added": "- Added a square-mouth face-rig option and its new face mesh.\n- Added a separate Wrist IK Auto-Rotation control.\n- Added drivers that hide inactive arm IK locators and pointers.\n- Added an eyebrow-width shape key and driver.\n- Restored the Armor collection.", "Fixed": "- Fixed rotation locks on mouth bone shapes.\n- Locked Z-axis movement for jaw and cheek controls.\n- Added limits to four middle-corner bones to prevent Z-fighting.\n- Fixed Global Mouth Position rotation and made teeth follow it and their respective jaw.\n- Corrected reversed left and right cheek bones.\n- Fixed transform space on Fancy Feet deform drivers.\n- Fixed the eyebrow driver, which used Armor Toggle instead of No Face.", "Changed": "- Set the default view transform to AgX and Look to Base Contrast.\n- Optimized the blend files.\n- Made arm IK and stretch blend smoothly instead of snapping between states.\n- Improved the arm and leg IK systems.\n  - Adjusted the leg and arm armatures.\n  - Removed IK constraints from upper-arm and upper-leg bones.\n  - Updated IK constraints on forearm and shin bones.\n- Updated arm bone colors.\n- Allowed deform controllers to switch between solid and wireframe display.\n- Updated face-control bone shapes with more consistent fillets.\n- Reorganized molar controls.\n- Enabled fang controls by default.\n- Improved face-controller spacing.\n- Adjusted Fancy Feet for more movement and better tracking.\n- Added the `Face.` prefix to face objects.\n- Increased rendered subdivision levels to 4 for face objects and 2 for torso and arms.\n- Updated the iris and sclera material to Gen 7.\n  - Integrated pupils into the iris node group.\n  - Simplified color, luminance, and global illumination handling.\n  - Consolidated gradient and heterochromia into a node group.\n  - Exposed advanced emission controls.", "Removed": "- Removed redundant `mmd` and `ant-landscape` custom properties.\n- Removed deprecated pupil drivers and the separate pupil material.\n- Removed the extruded head''s hat layer.", "Lite Rig": "- Removed the long hair rig, eyelashes, armor, extruded head, and eye sparkles.\n- Simplified mesh geometry.\n- Removed subdivision and auto-smooth modifiers.\n- Removed gradients from the iris and sclera materials."}', 6),
	('release', 'R7.0.0', 'Sakura Character Rig', '2024-07-15', '4.1', 'stated', '7.0.0', '{"Added": "- Added a separate pupil object and material.\n- Added a new SSS Weight input to the Gen 4 Base shader.\n- Added reflection light-path handling to the emission pass.\n- Added new bone shapes.\n- Added auto-smoothing modifiers to the arms, head, and torso.", "Changed": "- Simplified the armor mesh and material to one included texture.\n- Merged individual-properties controls into the main global-properties bone.\n- Updated the rig for Blender 4.1.\n- Increased mouth depth to five Minecraft pixels.\n- Reshaped the teeth into a horseshoe.\n- Remodeled the face mesh to prevent mouth clipping.\n- Reset custom vectors.\n- Adjusted the eye-sparkle shape key and driver.\n- Rebuilt face controls and divided properties among Total, Mouth, Eyes, and Eyebrows bones.\n- Made individual eye controls always visible.\n- Made the Flip bone optional and disabled it by default.\n- Disabled In Front display.\n- Renamed driver shape-key objects with the `_shape` suffix.\n- Replaced `cos(var)` inversion expressions with `1-var` and shortened driver variable names.\n- Made molars optional and disabled them by default.\n- Merged the hair rig into the SACR armature.\n- Renamed materials and fixed eye-white UVs.\n- Changed the default inner-mouth color to dark red.\n- Updated the Base shader to Gen 4, the Eyewhites shader to Gen 2, the Iris shader\n  to Gen 6, and the Eyebrow shader to Gen 3.\n- Updated all remaining shaders to use the new Base shader.\n- Set CPU rendering as the default and disabled viewport denoising and viewport noise threshold.\n- Disabled Film Transparent and reset color-management exposure.", "Removed": "- Removed pupil controls and drivers from the Iris Gen 6 shader except textured pupils.\n- Removed obsolete add-on custom properties.\n- Removed the internal changelog document to reduce file size."}', 7),
	('release', 'R6.1.0', 'Sakura Character Rig', '2024-08-28', NULL, NULL, '6.1.0', NULL, 8),
	('release', 'R6.0.0', 'Sakura Character Rig', '2022-01-26', NULL, NULL, '6.0.0', '{"Added": "- Added an improved female mesh.\n- Added five eyelash types.\n- Added an arm IK control to disable wrist auto-rotation.\n- Added a Master label to the master rig collection.", "Fixed": "- Enabled Z locks on affected face bones.\n- Removed a duplicate skin file and the PurgeThis material.\n- Renamed `EyeTex_Cat.png.001` to `EyeTex_Cat.png`.\n- Corrected weighting on the left eye''s middle side-control pins.\n- Corrected the square mouth shape.\n- Updated the iris-scale math expression.\n- Applied the teeth material to the teeth.\n- Replaced default object names and matched mesh names to object names.", "Changed": "- Increased loop creases on the eyelash lattice.\n- Removed the camera from the SACR collection.\n- Optimized the rig and reorganized its controls.\n- Enabled smooth mode on arms.\n- Renamed the hair rig object to SAHR V1 (Sakura''s Advanced Hair Rig).\n- Changed the SACR armature''s internal ID to SACR R3 to reflect its architecture.", "Removed": "- Removed adjustable iris size in favor of automatic pupil scaling.\n- Removed the text beside the head and a stray square from the face control panel."}', 9),
	('release', 'R5.2.0', 'Sakura Character Rig', '2021-11-11', NULL, NULL, '5.2.0', '{"Added": "- Added the square mouth and control-panel labels.\n- Restored armor with an updated control interface.\n- Added rigged hair.", "Fixed": "- Fixed iris scaling, eyebrow normals, and Alex arm normals.", "Changed": "- Simplified pupil controls and made pupils scale from the pupil control.\n- Moved the pupil control and made fang effectors always visible.\n- Added a separate SSS color input.\n- Expanded and reorganized iris and eye-white materials.\n- Reorganized and simplified the default UI.", "Removed": "- Removed the Pupil Size face property and diffuse shader option."}', 10),
	('release', 'R5.0.0', 'Sakura Character Rig', '2021-05-27', NULL, NULL, '5.0.0', '{"Added": "- Added separate emission-mask inputs for each eye.\n- Added pupils and custom-pupil support.\n- Added arm and leg stretching.\n- Added lattice shape keys for custom deformations.\n- Added scale restrictions for easier child presets.\n- Added two-step toggles for eyes and eyebrows and a separate mouth toggle.\n- Added simple smoothing controls for arms and torso.", "Fixed": "- Corrected and realigned UV maps.\n- Removed broken settings and drivers.", "Notes": "- To enable HD eyes, add UV Map and Image nodes manually. Set the UV Map node to\n  `HD_Map`, connect it to the texture, and connect that texture to the first color\n  input for both the left and right eyes. Repeat for HD eye whites.", "Changed": "- Changed pupil scaling, arm anchor points, and eyebrow thickness handling.\n- Updated bone shapes, female deformation, the default workspace, image names,\n  collection names, arm IK, eyebrow controls, and skeleton-layer organization.\n- Combined armature and mesh collections.\n- Set the Steve skin and materials as defaults.", "Removed": "- Removed round eyes, automatic HD skin compatibility, and the diffuse material."}', 11),
	('release', 'R4.2.0', 'Sakura Character Rig', '2021-02-24', NULL, NULL, '4.2.0', '{"Added": "- Added Easy Parent Objects support for the head and wrists.", "Fixed": "- Fixed parenting of extruded meshes, leg lattice alignment, eye UVs, teeth\n  alignment, eye-white emission controls, and subdivision on main meshes.\n- Optimized memory usage.", "Changed": "- Disabled the denoiser by default for systems without SSE4.2 support.\n- Re-enabled Extras and Origins in viewport display settings.\n- Updated materials, the default HD eye texture, and the template eye-white texture.\n- Redesigned bone shapes and changed the default skin.\n- Dropped the LTS tag.", "Removed": "- Removed the hybrid IK/FK system and restored a traditional switch."}', 12),
	('release', 'R4.1.2', 'Sakura Character Rig', NULL, NULL, NULL, NULL, NULL, 13),
	('release', 'R4.1.1', 'Sakura Character Rig', '2020-11-01', NULL, NULL, '4.1.1', '{"Added": "- Added eye derp controls.\n- Added HD compatibility to every build.\n- Added eyebrow emission support.", "Fixed": "- Parented eyelashes to the Eyelashes empty.\n- Improved performance.", "Changed": "- Updated all materials to the Gen 2 skin shader with built-in SSS.\n- Updated eyebrow controls and optimized the outliner.\n- Made the Extrude build the standard build.\n- Adjusted chest and hip pivots and redesigned hip and pelvis bone shapes.\n- Offset pupils and removed subdivision from everything except the head and eyebrows.\n- Remodeled pupil and mouth control shapes.\n- Changed the rig text to an extruded version object and character name.\n- Split eye, pupil, and eyebrow materials into left and right variants.\n- Updated the default skin, eye, and eyebrow materials.\n- Added two slim-arm modes: 1.16 and 1.8.\n- Reduced distribution to Standard and Lite builds.", "Removed": "- Removed MC Damage Hue, the gradient world setup, Anti-Lag, and armor."}', 14),
	('release', 'R4.1.0', 'Sakura Character Rig', '2020-07-24', NULL, NULL, '4.1.0', '{"Added": "- Added a legacy build for Blender 2.7x users.", "Fixed": "- Corrected the rig scale.\n- Removed a missing-file warning for `sakura.MEDIEVAL.png`."}', 15),
	('release', 'R4.0.0', 'Sakura Character Rig', '2020-07-19', NULL, NULL, '4.0.0', '{"Added": "- Added IK arms with automatic wrist rotation.\n- Restored molar controls from SACR V2.\n- Added a legacy build for Blender 2.7x users.", "Fixed": "- Prevented round eyes from rendering when disabled.\n- Corrected the left leg lattice assignment.\n- Fixed face subdivision clipping at the lowest eye setting.\n- Corrected smooth shading on torso and hip objects.\n- Made torso bone shapes protrude through armor.", "Changed": "- Combined the faceplate and head into one mesh for subsurface scattering.\n- Overhauled the skin material with emission, simpler controls, and diffuse shading.\n- Replaced the upper-arm bone shape to improve selection through armor.\n- Adjusted torso pivot points and face-rig controls.\n- Overhauled eyebrow and eye-white materials.\n- Updated default materials and colors."}', 16),
	('release', 'R3.0.0', 'Sakura Character Rig', '2020-06-25', NULL, NULL, '3.0.0', '{"Added": "- Added Fancy Feet.", "Changed": "- Redesigned the rig UI and moved property panels to the right side of the head.\n- Reworked armor, pupil, and eyebrow materials.\n- Simplified the 125-degree sharp-bend shape key.\n- Replaced female shape-key deformations with lattice deformations.\n- Rebuilt round eyes as one object.\n- Redesigned bone shapes and reduced the rig scale.\n- Adjusted default specular and roughness values and moved MC Damage to the skin material.\n- Rebuilt the face rig with a round mouth and new hierarchy.\n- Rebuilt the torso with smooth shading and bendy bones.\n- Reverted the material selector to a cube head."}', 17),
	('release', 'R2.0.0', 'Sakura Character Rig', '2020-04-28', NULL, NULL, '2.0.0', '{"Added": "- Added IK foot switches, armor, a face control panel, female mode, mouth emotion\n  controls, pointy teeth, and an extrudable rig build.\n- Made pupils scale with the main controller.", "Changed": "- Moved face controls to the Face Control object.\n- Improved mouth behavior, Alex arms, torso rotation, and wrist shape keys.\n- Updated the material object to display face materials when the face is enabled.\n- Increased viewport mesh detail and made pupils selectable by default.", "Removed": "- Removed Easy Pupil UVs; edit eye UVs manually instead."}', 18),
	('release', 'R1.1.0', 'Sakura Character Rig', NULL, NULL, NULL, NULL, NULL, 19),
	('release', 'R1.0.0', 'Sakura Character Rig', '2020-03-25', NULL, NULL, '1.0.0', '{"Added": "- Added an advanced face rig.\n- Added HD skin and eye support.\n- Added 125-degree sharp bends.\n- Added FK, global IK, and local IK arm controls."}', 20),
	('release', 'R0.1.5', 'Sakura Advanced Minecraft Rig', '2020-03-15', NULL, NULL, 'SAMR 0.1.5', '{"Added": "- Added wrists, global and local IK, and controls for toggling objects and modes.", "Changed": "- Rebuilt the torso.", "Known Issues": "- The rig did not yet include a face rig."}', 21),
	('release', 'R0.1.0', 'Sakura Advanced Minecraft Rig', '2020-03-15', NULL, NULL, 'SAMR 0.1.0', NULL, 22),
	('beta', 'B7.5.0', 'Sakura Character Rig', NULL, NULL, NULL, NULL, NULL, 23),
	('beta', 'B7.0.0', 'Sakura Character Rig', NULL, NULL, NULL, NULL, NULL, 24),
	('beta', 'B6.0.0', 'Sakura Character Rig', NULL, NULL, NULL, NULL, NULL, 25),
	('beta', 'B5.2.0', 'Sakura Character Rig', NULL, NULL, NULL, NULL, NULL, 26),
	('beta', 'B4.0.0', 'Sakura Character Rig', NULL, NULL, NULL, NULL, NULL, 27),
	('beta', 'B3.0.0', 'Sakura Character Rig', NULL, NULL, NULL, NULL, NULL, 28),
	('canary', 'C7.2.0', 'Sakura Character Rig', NULL, NULL, NULL, NULL, NULL, 29),
	('canary', 'C7.1.0', 'Sakura Character Rig', NULL, NULL, NULL, NULL, NULL, 30),
	('canary', 'C7.0.0', 'Sakura Character Rig', NULL, NULL, NULL, NULL, NULL, 31),
	('canary', 'C6.0.0', 'Sakura Character Rig', NULL, NULL, NULL, NULL, NULL, 32),
	('canary', 'C5.2.0', 'Sakura Character Rig', NULL, NULL, NULL, NULL, NULL, 33),
	('canary', 'C5.0.0', 'Sakura Character Rig', NULL, NULL, NULL, NULL, NULL, 34),
	('canary', 'C4.1.0', 'Sakura Character Rig', NULL, NULL, NULL, NULL, NULL, 35),
	('canary', 'C4.0.0', 'Sakura Character Rig', NULL, NULL, NULL, NULL, NULL, 36),
	('canary', 'C3.0.0', 'Sakura Character Rig', NULL, NULL, NULL, NULL, NULL, 37);



ALTER TABLE ONLY public.blender_development_artifacts
    ADD CONSTRAINT blender_development_artifacts_branch_key_major_key_display__key UNIQUE (branch_key, major_key, display_order);



ALTER TABLE ONLY public.blender_development_artifacts
    ADD CONSTRAINT blender_development_artifacts_cdn_path_key UNIQUE (cdn_path);



ALTER TABLE ONLY public.blender_development_artifacts
    ADD CONSTRAINT blender_development_artifacts_pkey PRIMARY KEY (branch_key, version);



ALTER TABLE ONLY public.blender_development_branches
    ADD CONSTRAINT blender_development_branches_display_order_key UNIQUE (display_order);



ALTER TABLE ONLY public.blender_development_branches
    ADD CONSTRAINT blender_development_branches_pkey PRIMARY KEY (branch_key);



ALTER TABLE ONLY public.content_documents
    ADD CONSTRAINT content_documents_pkey PRIMARY KEY (document_key);



ALTER TABLE ONLY public.project_renders
    ADD CONSTRAINT project_renders_pkey PRIMARY KEY (base_path);



ALTER TABLE ONLY public.project_sakura_rig_interface_artifacts
    ADD CONSTRAINT project_sakura_rig_interface_artifacts_pkey PRIMARY KEY (addon_key, branch_key, version_key, build_key);



ALTER TABLE ONLY public.sacr_artifacts
    ADD CONSTRAINT sacr_artifacts_branch_key_version_display_order_key UNIQUE (branch_key, version, display_order);



ALTER TABLE ONLY public.sacr_artifacts
    ADD CONSTRAINT sacr_artifacts_cdn_path_key UNIQUE (cdn_path);



ALTER TABLE ONLY public.sacr_artifacts
    ADD CONSTRAINT sacr_artifacts_pkey PRIMARY KEY (branch_key, version, build_key);



ALTER TABLE ONLY public.sacr_branches
    ADD CONSTRAINT sacr_branches_display_order_key UNIQUE (display_order);



ALTER TABLE ONLY public.sacr_branches
    ADD CONSTRAINT sacr_branches_pkey PRIMARY KEY (branch_key);



ALTER TABLE ONLY public.sacr_releases
    ADD CONSTRAINT sacr_releases_branch_key_display_order_key UNIQUE (branch_key, display_order);



ALTER TABLE ONLY public.sacr_releases
    ADD CONSTRAINT sacr_releases_pkey PRIMARY KEY (branch_key, version);



CREATE INDEX project_renders_publish_order_idx ON public.project_renders USING btree (publish_date DESC, slug);



ALTER TABLE ONLY public.blender_development_artifacts
    ADD CONSTRAINT blender_development_artifacts_branch_key_fkey FOREIGN KEY (branch_key) REFERENCES public.blender_development_branches(branch_key);



ALTER TABLE ONLY public.sacr_artifacts
    ADD CONSTRAINT sacr_artifacts_branch_key_version_fkey FOREIGN KEY (branch_key, version) REFERENCES public.sacr_releases(branch_key, version);



ALTER TABLE ONLY public.sacr_releases
    ADD CONSTRAINT sacr_releases_branch_key_fkey FOREIGN KEY (branch_key) REFERENCES public.sacr_branches(branch_key);
