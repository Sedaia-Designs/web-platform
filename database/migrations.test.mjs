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

/** Production's ledger entries, by name and SHA-256, which their files must keep matching. */
const productionLedger = [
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
