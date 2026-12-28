import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copyFile, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL, URL } from 'node:url';
import {
    applyMigration,
    loadMigrations,
    migrationName,
    splitSql,
    validateHistory,
} from './migrations.mjs';
import { productionLedger } from './production-ledger.mjs';

/** A temporary copy of the migration files, for adding or changing them. */
async function withMigrationDir(work) {
    const dir = await mkdtemp(join(tmpdir(), 'migrations-'));
    const source = new URL('./', import.meta.url);
    try {
        for (const name of await readdir(source))
            if (migrationName.test(name))
                await copyFile(new URL(name, source), join(dir, name));
        await work(dir, pathToFileURL(`${dir}/`));
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}

test('the files from 001 to 016 match production ledger, without 003', async () => {
    const all = await loadMigrations(new URL('./', import.meta.url));
    assert.deepEqual(
        all
            .slice(0, productionLedger.length)
            .map(({ name, checksum }) => [name, checksum]),
        productionLedger,
    );
});

test('every migration file has executable SQL, numbered from 017 after production', async () => {
    const all = await loadMigrations(new URL('./', import.meta.url));
    assert.deepEqual(
        all.slice(productionLedger.length).map((item) => item.number),
        all.slice(productionLedger.length).map((_, index) => 17 + index),
    );
    for (const item of all) {
        assert.ok(item.statements.length > 0, `${item.name} has no statements`);
        assert.ok(
            item.statements.every((statement) => statement.trim() !== ''),
            `${item.name} has an empty statement`,
        );
    }
});

test('changed, missing, and out-of-order history fails; complete history is idempotent', async () => {
    const all = await loadMigrations(new URL('./', import.meta.url));
    const history = all.map(({ name, checksum }) => ({ name, checksum }));
    assert.deepEqual(validateHistory(all, history), []);
    assert.equal(
        validateHistory(all, history.slice(0, 2)).length,
        all.length - 2,
    );
    assert.throws(
        () =>
            validateHistory(all, [{ ...history[0], checksum: '0'.repeat(64) }]),
        /Changed checksum/,
    );
    assert.throws(
        () => validateHistory(all, [history[1]]),
        /Missing or out-of-order/,
    );
    assert.throws(
        () =>
            validateHistory(all, [
                ...history,
                { name: '099_x.sql', checksum: '0'.repeat(64) },
            ]),
        /unknown migrations/,
    );
});

test('failure keeps history unchanged and retry includes SQL with its ledger insert', async () => {
    await withMigrationDir(async (dir, url) => {
        const last = (await loadMigrations(url)).at(-1).number;
        await writeFile(
            join(dir, `${String(last + 1).padStart(3, '0')}_next.sql`),
            'SELECT 1; SELECT 2;',
        );
        const all = await loadMigrations(url);
        const history = all
            .slice(0, -1)
            .map(({ name, checksum }) => ({ name, checksum }));
        const before = [...history];
        const item = all.at(-1);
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
        assert.equal(validateHistory(all, history)[0], item);
        await applyMigration(sql, item, history);
        assert.equal(history.at(-1).name, item.name);
        assert.equal(
            batches[1].at(-1).startsWith('INSERT INTO schema_migrations'),
            true,
        );
    });
});

test('migrations stay contiguous without duplicates, retired numbers, or changed history', async () => {
    await withMigrationDir(async (dir, url) => {
        const next = (await loadMigrations(url)).at(-1).number + 1;
        const file = (number, name) =>
            join(dir, `${String(number).padStart(3, '0')}_${name}.sql`);
        await writeFile(file(next, 'next'), 'SELECT 1;');
        assert.equal((await loadMigrations(url)).at(-1).number, next);
        await writeFile(file(next, 'other'), 'SELECT 1;');
        await assert.rejects(loadMigrations(url), /Duplicate/);
        await rm(file(next, 'other'));
        await writeFile(file(next + 2, 'gap'), 'SELECT 1;');
        await assert.rejects(loadMigrations(url), /contiguous/);
        await rm(file(next + 2, 'gap'));
        await writeFile(file(3, 'split_plugin_artifacts'), 'SELECT 1;');
        await assert.rejects(loadMigrations(url), /retired/);
        await rm(file(3, 'split_plugin_artifacts'));
        await rm(join(dir, '014_render_catalog_view.sql'));
        await assert.rejects(loadMigrations(url), /contiguous/);
    });
});

test('a changed applied migration is rejected against the ledger', async () => {
    await withMigrationDir(async (dir, url) => {
        const history = productionLedger.map(([name, checksum]) => ({
            name,
            checksum,
        }));
        await writeFile(join(dir, '001_content_documents.sql'), 'SELECT 1;');
        const all = await loadMigrations(url);
        assert.throws(
            () => validateHistory(all, history),
            /Changed checksum for 001_content_documents.sql/,
        );
    });
});

test('SQL splitter preserves quoted semicolons and dollar blocks', () => {
    assert.deepEqual(
        splitSql(
            "BEGIN; SELECT ';'; DO $$ BEGIN RAISE NOTICE 'x;y'; END $$; COMMIT;",
        ),
        ["SELECT ';'", "DO $$ BEGIN RAISE NOTICE 'x;y'; END $$"],
    );
});
