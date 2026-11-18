import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL, URL } from 'node:url';
import {
    applyMigration,
    loadMigrations,
    splitSql,
    validateHistory,
} from './migrations.mjs';

/** A temporary copy of the baseline and manifest, for adding migration files. */
async function withMigrationDir(work) {
    const dir = await mkdtemp(join(tmpdir(), 'migrations-'));
    const source = new URL('./', import.meta.url);
    try {
        for (const name of ['baseline.sql', 'historical-migrations.json'])
            await copyFile(new URL(name, source), join(dir, name));
        await work(dir, pathToFileURL(`${dir}/`));
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}

test('history is the 14 production ledger entries, without 003 or executable SQL', async () => {
    const all = await loadMigrations(new URL('./', import.meta.url));
    const historical = all.slice(0, 14);
    assert.deepEqual(
        historical.map((item) => item.number),
        [1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    );
    assert.ok(historical.every((item) => item.statements === null));
});

test('the numbered migration files follow history, from 016, with executable SQL', async () => {
    const future = (await loadMigrations(new URL('./', import.meta.url))).slice(
        14,
    );
    assert.deepEqual(
        future.map((item) => item.number),
        future.map((_, index) => 16 + index),
    );
    for (const item of future) {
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
        await writeFile(join(dir, '016_next.sql'), 'SELECT 1; SELECT 2;');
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

test('historical migrations cannot run without SQL', async () => {
    const all = await loadMigrations(new URL('./', import.meta.url));
    await assert.rejects(applyMigration({}, all[0], []), /no executable SQL/);
});

test('future migrations start at 016 without gaps, duplicates, or historical files', async () => {
    await withMigrationDir(async (dir, url) => {
        await writeFile(join(dir, '016_next.sql'), 'SELECT 16;');
        assert.equal((await loadMigrations(url)).at(-1).number, 16);
        await writeFile(join(dir, '016_other.sql'), 'SELECT 16;');
        await assert.rejects(loadMigrations(url), /Duplicate/);
        await rm(join(dir, '016_other.sql'));
        await writeFile(join(dir, '018_gap.sql'), 'SELECT 18;');
        await assert.rejects(loadMigrations(url), /contiguous/);
        await rm(join(dir, '018_gap.sql'));
        await writeFile(join(dir, '015_old.sql'), 'SELECT 15;');
        await assert.rejects(loadMigrations(url), /covered by baseline/);
    });
});

test('a changed baseline is rejected', async () => {
    await withMigrationDir(async (dir, url) => {
        const baselinePath = join(dir, 'baseline.sql');
        await writeFile(
            baselinePath,
            `${await readFile(baselinePath, 'utf8')}\n-- changed`,
        );
        await assert.rejects(
            loadMigrations(url),
            /Changed checksum for baseline/,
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
