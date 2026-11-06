import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { neon } from '@neondatabase/serverless';

const source = resolve(process.argv[2] ?? '');
const databaseUrl = process.env.DATABASE_URL;

if (!process.argv[2] || !databaseUrl) {
    console.error(
        'Usage: DATABASE_URL=... node database/scripts/import-legacy-data.mjs /absolute/path/to/legacy/src/data',
    );
    process.exit(1);
}

async function* files(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) yield* files(path);
        else if (entry.isFile() && /\.(json|md)$/.test(entry.name)) yield path;
    }
}

const sql = neon(databaseUrl);
const contentTable = await sql.query(
    "SELECT to_regclass('public.content_documents') IS NOT NULL AS exists",
);
if (!contentTable[0].exists)
    throw new Error('Run database migrations before importing legacy content');

const projectCatalogFiles = new Set([
    'json/projects/addon-index.json',
    'json/projects/code.json',
    'json/projects/renders.json',
    'json/projects/sacr-index.json',
]);

let imported = 0;
for await (const path of files(source)) {
    const key = relative(source, path).split(sep).join('/');
    if (projectCatalogFiles.has(key)) continue;
    const content = await readFile(path, 'utf8');
    const hash = createHash('sha256').update(content).digest('hex');
    const type = path.endsWith('.json') ? 'json' : 'markdown';
    const json = type === 'json' ? JSON.stringify(JSON.parse(content)) : null;
    const markdown = type === 'markdown' ? content : null;

    await sql`
    INSERT INTO content_documents
      (document_key, document_type, json_content, text_content, source_sha256)
    VALUES (${key}, ${type}, ${json}::jsonb, ${markdown}, ${hash})
    ON CONFLICT (document_key) DO UPDATE SET
      document_type = EXCLUDED.document_type,
      json_content = EXCLUDED.json_content,
      text_content = EXCLUDED.text_content,
      source_sha256 = EXCLUDED.source_sha256,
      updated_at = NOW()
    WHERE content_documents.source_sha256 IS DISTINCT FROM EXCLUDED.source_sha256
  `;
    imported++;
}

console.log(`Imported ${imported} JSON and Markdown documents from ${source}`);
