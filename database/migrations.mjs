import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { URL } from 'node:url';

export const migrationName = /^(\d{3})_[a-z0-9_]+\.sql$/;

/** The last migration number covered by `baseline.sql`. */
const lastHistorical = 15;

/**
 * Production's history is fixed: `historical-migrations.json` lists the 14 ledger entries that
 * `baseline.sql` stands in for, by name and checksum only. Every later migration is a numbered
 * file in this directory, contiguous from 016.
 */
export async function loadMigrations(directory) {
    const manifest = JSON.parse(
        await readFile(
            new URL('historical-migrations.json', directory),
            'utf8',
        ),
    );
    if (!/^[0-9a-f]{64}$/.test(manifest.baselineChecksum ?? ''))
        throw new Error('Invalid baseline checksum in historical manifest');
    const baseline = await readFile(new URL('baseline.sql', directory), 'utf8');
    if (
        createHash('sha256').update(baseline).digest('hex') !==
        manifest.baselineChecksum
    )
        throw new Error('Changed checksum for baseline.sql');
    if (!Array.isArray(manifest.migrations) || !manifest.migrations.length)
        throw new Error('Historical manifest has no migrations');
    const historical = manifest.migrations.map((entry, index) => {
        const match = migrationName.exec(entry.name ?? '');
        if (
            !match ||
            Number(match[1]) > lastHistorical ||
            !/^[0-9a-f]{64}$/.test(entry.checksum ?? '')
        )
            throw new Error(
                `Invalid historical migration at position ${index + 1}`,
            );
        return {
            number: Number(match[1]),
            name: entry.name,
            checksum: entry.checksum,
            statements: null,
        };
    });
    const files = await readdir(directory);
    const invalid = files.find(
        (name) => /^\d{3}.*\.sql$/.test(name) && !migrationName.test(name),
    );
    if (invalid) throw new Error(`Invalid migration filename ${invalid}`);
    const numbered = files.filter((name) => migrationName.test(name)).sort();
    const stale = numbered.find(
        (name) => Number(migrationName.exec(name)[1]) <= lastHistorical,
    );
    if (stale)
        throw new Error(
            `Historical migration ${stale} must not be a file; it is covered by baseline.sql`,
        );
    const future = [];
    for (const name of numbered) {
        const number = Number(migrationName.exec(name)[1]);
        if (future.some((item) => item.number === number))
            throw new Error(`Duplicate migration number ${number}`);
        if (number !== lastHistorical + 1 + future.length)
            throw new Error(
                `Migration files must have contiguous numbers starting at ${String(lastHistorical + 1).padStart(3, '0')}`,
            );
        const source = await readFile(new URL(name, directory), 'utf8');
        future.push({
            number,
            name,
            checksum: createHash('sha256').update(source).digest('hex'),
            statements: splitSql(source),
        });
    }
    return historical.concat(future);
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
    if (!item.statements)
        throw new Error(`Migration ${item.name} has no executable SQL`);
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
