import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL, URL } from 'node:url';
import {
    applyMigration,
    loadMigrations,
    selectPath,
    splitSql,
    validateHistory,
} from './migrations.mjs';

test('fresh path skips legacy 003 and existing legacy path includes it', async () => {
    const all = await loadMigrations(new URL('./', import.meta.url));
    assert.equal(all.length, 15);
    assert.deepEqual(
        selectPath(all, 'fresh').map((item) => item.number),
        [1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    );
    assert.equal(selectPath(all, 'existing-legacy')[2].number, 3);
});

test('changed, missing, and out-of-order history fails; complete history is idempotent', async () => {
    const selected = selectPath(
        await loadMigrations(new URL('./', import.meta.url)),
        'fresh',
    );
    const history = selected.map(({ name, checksum }) => ({ name, checksum }));
    assert.deepEqual(validateHistory(selected, history), []);
    assert.equal(
        validateHistory(selected, history.slice(0, 2)).length,
        selected.length - 2,
    );
    assert.throws(
        () =>
            validateHistory(selected, [
                { ...history[0], checksum: '0'.repeat(64) },
            ]),
        /Changed checksum/,
    );
    assert.throws(
        () => validateHistory(selected, [history[1]]),
        /Missing or out-of-order/,
    );
    assert.throws(
        () => validateHistory(selected, [history[0], history[2]]),
        /Missing or out-of-order/,
    );
});

test('failure keeps history unchanged and retry includes SQL with its ledger insert', async () => {
    const selected = selectPath(
        await loadMigrations(new URL('./', import.meta.url)),
        'fresh',
    );
    const history = selected
        .slice(0, 2)
        .map(({ name, checksum }) => ({ name, checksum }));
    const before = [...history];
    const item = selected[2];
    const batches = [];
    const sql = {
        transaction: async (work) => {
            const statements = [];
            batches.push(statements);
            await work({
                query: async (statement) => {
                    statements.push(statement);
                    if (batches.length === 1 && statements.length === 2)
                        throw new Error('SQL failed');
                },
            });
        },
    };
    await assert.rejects(applyMigration(sql, item, history), /SQL failed/);
    assert.deepEqual(history, before);
    assert.equal(validateHistory(selected, history)[0], item);
    await applyMigration(sql, item, history);
    assert.equal(history[2].name, item.name);
    assert.equal(
        batches[1].at(-1).startsWith('INSERT INTO schema_migrations'),
        true,
    );
});

test('rejects duplicate and missing migration numbers', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'migrations-'));
    try {
        await writeFile(join(dir, '001_a.sql'), 'SELECT 1;');
        await writeFile(join(dir, '001_b.sql'), 'SELECT 2;');
        await assert.rejects(
            loadMigrations(pathToFileURL(`${dir}/`)),
            /Duplicate/,
        );
        await rm(join(dir, '001_b.sql'));
        await writeFile(join(dir, '003_c.sql'), 'SELECT 3;');
        await assert.rejects(
            loadMigrations(pathToFileURL(`${dir}/`)),
            /contiguous/,
        );
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
});

test('compacted history rejects changed archived SQL and baseline', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'migration-history-'));
    const source = new URL('./', import.meta.url);
    try {
        for (const name of [
            'baseline.sql',
            'historical-migrations.json',
            '015_retire_unused_project_tables.sql',
        ]) {
            await copyFile(new URL(name, source), join(dir, name));
        }
        const url = pathToFileURL(`${dir}/`);
        const manifestPath = join(dir, 'historical-migrations.json');
        const original = await readFile(manifestPath, 'utf8');
        const manifest = JSON.parse(original);
        manifest.migrations[4].source += '\n-- changed';
        await writeFile(manifestPath, JSON.stringify(manifest));
        await assert.rejects(loadMigrations(url), /Changed checksum/);
        await writeFile(manifestPath, original);
        const baselinePath = join(dir, 'baseline.sql');
        await writeFile(
            baselinePath,
            `${await readFile(baselinePath, 'utf8')}\n-- changed`,
        );
        await assert.rejects(
            loadMigrations(url),
            /Changed checksum for baseline/,
        );
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
});

test('future migrations follow compacted history without gaps', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'migration-future-'));
    const source = new URL('./', import.meta.url);
    try {
        for (const name of [
            'baseline.sql',
            'historical-migrations.json',
            '015_retire_unused_project_tables.sql',
        ]) {
            await copyFile(new URL(name, source), join(dir, name));
        }
        const url = pathToFileURL(`${dir}/`);
        await writeFile(join(dir, '016_next.sql'), 'SELECT 16;');
        const all = await loadMigrations(url);
        assert.equal(all.at(-1).number, 16);
        await writeFile(join(dir, '018_gap.sql'), 'SELECT 18;');
        await assert.rejects(loadMigrations(url), /contiguous/);
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
});

test('SQL splitter preserves quoted semicolons and dollar blocks', () => {
    assert.deepEqual(
        splitSql(
            "BEGIN; SELECT ';'; DO $$ BEGIN RAISE NOTICE 'x;y'; END $$; COMMIT;",
        ),
        ["SELECT ';'", "DO $$ BEGIN RAISE NOTICE 'x;y'; END $$"],
    );
});
