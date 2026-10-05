import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { loadProjectCatalog } from './project-catalog-data.mjs';

const dryRun = process.argv.includes('--dry-run');
const directoryArg = process.argv.slice(2).find((arg) => arg !== '--dry-run');
if (!directoryArg) {
    console.error(
        'Usage: node scripts/import-project-catalog.mjs /absolute/path/to/legacy/src/data/json/projects [--dry-run]',
    );
    process.exit(1);
}

const catalog = await loadProjectCatalog(resolve(directoryArg));
const counts = Object.fromEntries(
    Object.entries(catalog).map(([name, rows]) => [name, rows.length]),
);
if (dryRun) {
    console.log(`Validated project catalog: ${JSON.stringify(counts)}`);
    process.exit(0);
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
    console.error('DATABASE_URL is required to import the project catalog');
    process.exit(1);
}

const { neon } = await import('@neondatabase/serverless');
const sql = neon(databaseUrl);
const schema = await readFile(
    new URL('../../../database/002_project_catalog.sql', import.meta.url),
    'utf8',
);
for (const statement of schema
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)) {
    await sql.query(statement);
}

for (const row of catalog.addons) {
    const table = {
        BlenderDevelopment: 'project_blender_development_artifacts',
        SakuraRigUtilities: 'project_sakura_rig_interface_artifacts',
    }[row.productKey];
    if (!table) {
        throw new Error(`Unknown add-on catalog key: ${row.productKey}`);
    }
    const branchKey = row.branchKey === 'dev' ? 'development' : row.branchKey;
    await sql.query(`
    INSERT INTO ${table}
      (addon_key, branch_key, version_key, build_key, addon_order, branch_order,
       version_order, build_order, addon_data, branch_data, version_data, build_data,
       source_artifact_path, source_sha256)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8,
            $9::jsonb, $10::jsonb, $11::jsonb, $12::jsonb, $13, $14)
    ON CONFLICT (addon_key, branch_key, version_key, build_key) DO UPDATE SET
      addon_order = EXCLUDED.addon_order,
      branch_order = EXCLUDED.branch_order,
      version_order = EXCLUDED.version_order,
      build_order = EXCLUDED.build_order,
      addon_data = EXCLUDED.addon_data,
      branch_data = EXCLUDED.branch_data,
      version_data = EXCLUDED.version_data,
      build_data = EXCLUDED.build_data,
      source_artifact_path = EXCLUDED.source_artifact_path,
      source_sha256 = EXCLUDED.source_sha256,
      imported_at = NOW()
    WHERE ${table}.source_sha256 IS DISTINCT FROM EXCLUDED.source_sha256
       OR ${table}.addon_order IS DISTINCT FROM EXCLUDED.addon_order
       OR ${table}.branch_order IS DISTINCT FROM EXCLUDED.branch_order
       OR ${table}.version_order IS DISTINCT FROM EXCLUDED.version_order
       OR ${table}.build_order IS DISTINCT FROM EXCLUDED.build_order
  `, [row.productKey, branchKey, row.versionKey, row.buildKey,
        row.productOrder, row.branchOrder, row.versionOrder, row.buildOrder,
        JSON.stringify(row.productData), JSON.stringify(row.branchData),
        JSON.stringify(row.versionData), JSON.stringify(row.buildData),
        row.sourceArtifactPath, row.sourceSha256]);
}

for (const card of catalog.cards) {
    await sql`
    INSERT INTO project_code_cards
      (card_key, display_order, title, description, source_image_path, image_width,
       image_height, image_description, image_alt, image_fit, link_path, source_sha256)
    VALUES (${card.cardKey}, ${card.displayOrder}, ${card.title}, ${card.description},
            ${card.imageSrc}, ${card.width}, ${card.height}, ${card.imageDescription},
            ${card.imageAlt}, ${card.imageFit}, ${card.linkPath}, ${card.sourceSha256})
    ON CONFLICT (card_key) DO UPDATE SET
      display_order = EXCLUDED.display_order,
      title = EXCLUDED.title,
      description = EXCLUDED.description,
      source_image_path = EXCLUDED.source_image_path,
      image_width = EXCLUDED.image_width,
      image_height = EXCLUDED.image_height,
      image_description = EXCLUDED.image_description,
      image_alt = EXCLUDED.image_alt,
      image_fit = EXCLUDED.image_fit,
      link_path = EXCLUDED.link_path,
      source_sha256 = EXCLUDED.source_sha256,
      imported_at = NOW()
    WHERE project_code_cards.source_sha256 IS DISTINCT FROM EXCLUDED.source_sha256
       OR project_code_cards.display_order IS DISTINCT FROM EXCLUDED.display_order
  `;
}

for (const image of catalog.images) {
    await sql`
    INSERT INTO project_renders
      (render_key, display_order, name, source_image_path, image_width, image_height,
       description, tags, link_path, rendered_on, image_fit, source_sha256)
    VALUES (${image.renderKey}, ${image.displayOrder}, ${image.name}, ${image.filename},
            ${image.width}, ${image.height}, ${image.description}, ${JSON.stringify(image.tags)}::jsonb,
            ${image.link}, ${image.date}, ${image.imageFit}, ${image.sourceSha256})
    ON CONFLICT (render_key) DO UPDATE SET
      display_order = EXCLUDED.display_order,
      name = EXCLUDED.name,
      source_image_path = EXCLUDED.source_image_path,
      image_width = EXCLUDED.image_width,
      image_height = EXCLUDED.image_height,
      description = EXCLUDED.description,
      tags = EXCLUDED.tags,
      link_path = EXCLUDED.link_path,
      rendered_on = EXCLUDED.rendered_on,
      image_fit = EXCLUDED.image_fit,
      source_sha256 = EXCLUDED.source_sha256,
      imported_at = NOW()
    WHERE project_renders.source_sha256 IS DISTINCT FROM EXCLUDED.source_sha256
       OR project_renders.display_order IS DISTINCT FROM EXCLUDED.display_order
  `;
}

console.log(`Imported project catalog: ${JSON.stringify(counts)}`);
