import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { URL } from 'node:url';

export const migrationName = /^(\d{3})_[a-z0-9_]+\.sql$/;

/**
 * Numbers that are permanently unused. `003_split_plugin_artifacts.sql` was a one-off upgrade for
 * databases older than production and never entered its ledger.
 */
const retiredNumbers = new Set([3]);

/** The next expected migration number after `number`, skipping retired numbers. */
const nextNumber = (number) => {
    let next = number + 1;
    while (retiredNumbers.has(next)) next++;
    return next;
};

/**
 * Every migration is a numbered file in this directory, contiguous from 001 apart from the
 * retired numbers. The files are applied exactly as written: production's ledger records their
 * checksums, so an applied file must never change.
 */
export async function loadMigrations(directory) {
    const files = await readdir(directory);
    const invalid = files.find(
        (name) => /^\d{3}.*\.sql$/.test(name) && !migrationName.test(name),
    );
    if (invalid) throw new Error(`Invalid migration filename ${invalid}`);
    const numbered = files.filter((name) => migrationName.test(name)).sort();
    const migrations = [];
    for (const name of numbered) {
        const number = Number(migrationName.exec(name)[1]);
        if (migrations.some((item) => item.number === number))
            throw new Error(`Duplicate migration number ${number}`);
        if (retiredNumbers.has(number))
            throw new Error(`Migration number ${number} is retired`);
        if (number !== nextNumber(migrations.at(-1)?.number ?? 0))
            throw new Error(
                'Migration files must have contiguous numbers starting at 001',
            );
        const source = await readFile(new URL(name, directory), 'utf8');
        migrations.push({
            number,
            name,
            checksum: createHash('sha256').update(source).digest('hex'),
            statements: splitSql(source),
        });
    }
    if (!migrations.length) throw new Error('No migration files found');
    return migrations;
}

export function splitSql(source) {
    const statements = [];
    let start = 0;
    let quote = null;
    let dollar = null;
    let line = false;
    let block = false;
    for (let i = 0; i < source.length; i++) {
        const c = source[i],
            next = source[i + 1];
        if (line) {
            if (c === '\n') line = false;
            continue;
        }
        if (block) {
            if (c === '*' && next === '/') {
                block = false;
                i++;
            }
            continue;
        }
        if (quote) {
            if (c === quote) {
                if (next === quote) i++;
                else quote = null;
            }
            continue;
        }
        if (dollar) {
            if (source.startsWith(dollar, i)) {
                i += dollar.length - 1;
                dollar = null;
            }
            continue;
        }
        if (c === '-' && next === '-') {
            line = true;
            i++;
            continue;
        }
        if (c === '/' && next === '*') {
            block = true;
            i++;
            continue;
        }
        if (c === "'" || c === '"') {
            quote = c;
            continue;
        }
        if (c === '$') {
            const match = /^\$[a-zA-Z_0-9]*\$/.exec(source.slice(i));
            if (match) {
                dollar = match[0];
                i += dollar.length - 1;
                continue;
            }
        }
        if (c === ';') {
            statements.push(source.slice(start, i).trim());
            start = i + 1;
        }
    }
    if (quote || dollar || block)
        throw new Error('Unterminated SQL string or comment');
    if (source.slice(start).trim()) statements.push(source.slice(start).trim());
    return statements.filter((statement) => {
        const body = statement.replace(/--[^\n]*/g, '').trim();
        return body && !/^(BEGIN|COMMIT)$/i.test(body);
    });
}

export function validateHistory(selected, history) {
    if (history.length > selected.length)
        throw new Error('Ledger has unknown migrations');
    for (let i = 0; i < history.length; i++) {
        const actual = history[i],
            expected = selected[i];
        if (!expected || actual.name !== expected.name)
            throw new Error(
                `Missing or out-of-order migration at position ${i + 1}: ${actual.name}`,
            );
        if (actual.checksum !== expected.checksum)
            throw new Error(`Changed checksum for ${actual.name}`);
    }
    return selected.slice(history.length);
}

export async function applyMigration(sql, item, history) {
    const expected = history.map((row) => `${row.name}:${row.checksum}`);
    const literal = `ARRAY[${expected.map((value) => `'${value.replaceAll("'", "''")}'`).join(', ')}]::text[]`;
    const guard = `DO $$ BEGIN
        PERFORM pg_advisory_xact_lock(823614902);
        IF COALESCE((SELECT array_agg(migration_name || ':' || checksum ORDER BY applied_at, migration_name) FROM schema_migrations), ARRAY[]::text[]) <> ${literal}
        THEN RAISE EXCEPTION 'Migration ledger changed during application'; END IF;
    END $$`;
    await sql.transaction(async (tx) => {
        await tx.query(guard);
        for (const statement of item.statements) await tx.query(statement);
        await tx.query(
            'INSERT INTO schema_migrations (migration_name, checksum) VALUES ($1, $2)',
            [item.name, item.checksum],
        );
    });
    history.push({ name: item.name, checksum: item.checksum });
}

export const ledgerSql = `CREATE TABLE IF NOT EXISTS schema_migrations (
    migration_name TEXT PRIMARY KEY,
    checksum CHAR(64) NOT NULL CHECK (checksum ~ '^[0-9a-f]{64}$'),
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
)`;

export const catalogChecks = [
    [
        'SACR releases exist',
        'SELECT count(*) > 0 AS ok FROM sacr_releases',
        true,
    ],
    [
        'SACR artifacts exist',
        'SELECT count(*) > 0 AS ok FROM sacr_artifacts',
        true,
    ],
    [
        'Blender artifacts exist',
        'SELECT count(*) > 0 AS ok FROM blender_development_artifacts',
        true,
    ],
    ['renders exist', 'SELECT count(*) > 0 AS ok FROM project_renders', true],
    [
        'SACR view',
        'SELECT jsonb_typeof(data) AS shape FROM sacr_download_catalog',
        'object',
    ],
    [
        'Blender view',
        'SELECT jsonb_typeof(data) AS shape FROM blender_development_download_catalog',
        'object',
    ],
    [
        'render view',
        'SELECT jsonb_typeof(data) AS shape FROM render_catalog',
        'array',
    ],
    [
        'SACR branches',
        "SELECT data->'branches' ?& ARRAY['release','beta','canary'] AS ok FROM sacr_download_catalog",
        true,
    ],
    [
        'Blender branches',
        "SELECT data->'branches' ?& ARRAY['beta','canary'] AS ok FROM blender_development_download_catalog",
        true,
    ],
    [
        'render view lists every render',
        'SELECT jsonb_array_length(data) = (SELECT count(*) FROM project_renders) AS ok FROM render_catalog',
        true,
    ],
    [
        'render fields',
        "SELECT bool_and(item.value ?& ARRAY['slug','publishDate','imagePath','tags','contentHash']) AS ok FROM render_catalog, jsonb_array_elements(data) item",
        true,
    ],
    [
        'creation render view',
        'SELECT jsonb_typeof(data) AS shape FROM creation_render_catalog',
        'array',
    ],
    [
        'creation render view lists every public render',
        'SELECT jsonb_array_length(data) = (SELECT count(*) FROM creation_renders WHERE publish_date <= catalog_today() AND NOT hidden AND delete_after IS NULL) AS ok FROM creation_render_catalog',
        true,
    ],
    [
        'creation render fields',
        "SELECT COALESCE(bool_and(item.value ?& ARRAY['id','slug','publishDate','imagePath','imageWidth','imageHeight','imageAlt','tags','mature']), true) AS ok FROM creation_render_catalog, jsonb_array_elements(data) item",
        true,
    ],
    [
        'SACR artifact fields',
        "SELECT bool_and(a.value ?& ARRAY['buildKey','path','sizeBytes','sha256']) AS ok FROM sacr_download_catalog, jsonb_each(data->'branches') b, jsonb_array_elements(b.value->'versions') v, jsonb_array_elements(v.value->'builds') a",
        true,
    ],
    [
        'Blender artifact fields',
        "SELECT bool_and(a.value ?& ARRAY['version','fileName','path','sizeBytes','sha256']) AS ok FROM blender_development_download_catalog, jsonb_each(data->'branches') b, jsonb_each(b.value) m, jsonb_array_elements(m.value) a",
        true,
    ],
    [
        'release projects exist',
        'SELECT count(*) > 0 AS ok FROM release_projects',
        true,
    ],
    [
        'release view lists every project',
        'SELECT (SELECT count(*) FROM release_catalog) = (SELECT count(*) FROM release_projects) AS ok',
        true,
    ],
    [
        'release view branches',
        "SELECT bool_and(jsonb_typeof(data->'branches') = 'array') AS ok FROM release_catalog",
        true,
    ],
    [
        'release fields',
        "SELECT COALESCE(bool_and(r.value ?& ARRAY['version','displayVersion','major','publishDate','gitTag','changelog','notes','labels','listingVersions','builds']), true) AS ok FROM release_catalog, jsonb_array_elements(data->'branches') b, jsonb_array_elements(b.value->'releases') r",
        true,
    ],
    [
        'release listing versions are arrays',
        "SELECT COALESCE(bool_and(jsonb_typeof(r.value->'listingVersions') = 'array'), true) AS ok FROM release_catalog, jsonb_array_elements(data->'branches') b, jsonb_array_elements(b.value->'releases') r",
        true,
    ],
    [
        'release listing version fields',
        "SELECT COALESCE(bool_and(v.value ?& ARRAY['platform','identity','version'] AND jsonb_typeof(v.value->'platform') = 'string' AND jsonb_typeof(v.value->'identity') = 'string' AND jsonb_typeof(v.value->'version') = 'string'), true) AS ok FROM release_catalog, jsonb_array_elements(data->'branches') b, jsonb_array_elements(b.value->'releases') r, jsonb_array_elements(r.value->'listingVersions') v",
        true,
    ],
    [
        'release view lists every public listing version',
        "SELECT (SELECT COALESCE(sum(jsonb_array_length(r.value->'listingVersions')), 0) FROM release_catalog, jsonb_array_elements(data->'branches') b, jsonb_array_elements(b.value->'releases') r) = (SELECT count(*) FROM release_listing_versions v JOIN release_listings m ON m.id = v.listing_id JOIN releases r ON r.id = v.release_id WHERE m.per_release_versions AND NOT m.hidden AND m.state IS NOT NULL AND r.publish_date <= catalog_today() AND NOT r.hidden AND r.delete_after IS NULL) AS ok",
        true,
    ],
    [
        'release build fields',
        "SELECT COALESCE(bool_and(a.value ?& ARRAY['buildKey','fileName','path','sizeBytes','sha256']), true) AS ok FROM release_catalog, jsonb_array_elements(data->'branches') b, jsonb_array_elements(b.value->'releases') r, jsonb_array_elements(r.value->'builds') a",
        true,
    ],
    [
        'release view listings',
        "SELECT bool_and(jsonb_typeof(data->'listings') = 'array') AS ok FROM release_catalog",
        true,
    ],
    [
        'release view lists every public listing',
        "SELECT (SELECT COALESCE(sum(jsonb_array_length(data->'listings')), 0) FROM release_catalog) = (SELECT count(*) FROM release_listings WHERE NOT hidden AND state IS NOT NULL) AS ok",
        true,
    ],
    [
        'release listing fields',
        "SELECT COALESCE(bool_and(m.value ?& ARRAY['platform','pageUrl','state','fields','snapshot'] AND m.value->>'state' IN ('live','pending','unavailable','missing','error') AND (jsonb_typeof(m.value->'snapshot') = 'object' OR (jsonb_typeof(m.value->'snapshot') = 'null' AND m.value->>'state' IN ('error','missing')))), true) AS ok FROM release_catalog, jsonb_array_elements(data->'listings') m",
        true,
    ],
    [
        'duplicate SACR paths',
        'SELECT count(*)::int AS count FROM (SELECT cdn_path FROM sacr_artifacts GROUP BY cdn_path HAVING count(*) > 1) duplicates',
        0,
    ],
    [
        'duplicate Blender paths',
        'SELECT count(*)::int AS count FROM (SELECT cdn_path FROM blender_development_artifacts GROUP BY cdn_path HAVING count(*) > 1) duplicates',
        0,
    ],
];
