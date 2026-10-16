import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { URL } from 'node:url';
import {
    applyMigration,
    catalogChecks,
    ledgerSql,
    loadMigrations,
    selectPath,
    splitSql,
    validateHistory,
} from './migrations.mjs';
import { connectDatabase } from './pg-client.mjs';

const args = process.argv.slice(2);
const command = args[0];
const option = (key) => {
    const index = args.indexOf(key);
    return index < 0 ? undefined : args[index + 1];
};
const path = option('--path');
const directory = new URL('./', import.meta.url);
const selected = selectPath(await loadMigrations(directory), path);
if (!['check', 'apply', 'baseline', 'verify-catalog'].includes(command))
    throw new Error('Use check, apply, baseline, or verify-catalog');
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const sql = await connectDatabase(process.env.DATABASE_URL);
try {
    const ledgerExists = (
        await sql.query(
            "SELECT to_regclass('public.schema_migrations') IS NOT NULL AS exists",
        )
    )[0].exists;
    const history = ledgerExists
        ? await sql.query(
              'SELECT migration_name AS name, checksum FROM schema_migrations ORDER BY applied_at, migration_name',
          )
        : [];
    let pending = validateHistory(selected, history);

    async function verifyCatalog() {
        for (const [label, query, expected] of catalogChecks) {
            const row = (await sql.query(query))[0];
            const actual = row.count ?? row.shape ?? row.ok;
            if (actual !== expected)
                throw new Error(
                    `${label}: expected ${expected}, got ${actual}`,
                );
            console.log(`${label}: ${actual}`);
        }
    }

    if (command === 'check') {
        console.log(
            `Applied: ${history.map((item) => item.name).join(', ') || '(none)'}`,
        );
        console.log(
            `Pending: ${pending.map((item) => item.name).join(', ') || '(none)'}`,
        );
    } else if (command === 'verify-catalog') {
        if (pending.length)
            throw new Error('Cannot verify catalog with pending migrations');
        await verifyCatalog();
    } else if (command === 'baseline') {
        if (path === 'fresh')
            throw new Error(
                'Fresh databases must apply migrations, not baseline them',
            );
        if (ledgerExists)
            throw new Error(
                'Ledger already exists; baseline is a one-time operation',
            );
        const through = Number(option('--through'));
        const prefix = selected.filter((item) => item.number <= through);
        if (!prefix.length || prefix.at(-1).number !== through)
            throw new Error('Choose a valid --through migration number');
        if (path === 'existing-legacy' && through !== 2)
            throw new Error('Legacy conversion baseline must stop at 002');
        if (path === 'existing-current' && through < 4)
            throw new Error(
                'Current database baseline must start at 004 or later',
            );
        if (option('--reviewed') !== String(through))
            throw new Error(
                'Pass --reviewed with the same number after reviewing the schema and applied files',
            );
        // A baseline records an operator-reviewed history; it does not execute old SQL.
        await sql.transaction(async (tx) => {
            await tx.query(ledgerSql);
            for (const item of prefix) {
                await tx.query(
                    'INSERT INTO schema_migrations (migration_name, checksum) VALUES ($1, $2)',
                    [item.name, item.checksum],
                );
            }
        });
        console.log(`Baselined: ${prefix.map((item) => item.name).join(', ')}`);
    } else {
        if (option('--approved') !== 'apply')
            throw new Error('Explicit --approved apply is required');
        if (!ledgerExists && path !== 'fresh')
            throw new Error(
                'Baseline the reviewed existing database before applying migrations',
            );
        if (!ledgerExists) {
            const existing = (
                await sql.query(
                    "SELECT EXISTS (SELECT 1 FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'v', 'm', 'p')) AS exists",
                )
            )[0].exists;
            if (existing)
                throw new Error('Fresh path requires an empty database');
            const manifest = JSON.parse(
                await readFile(
                    new URL('historical-migrations.json', directory),
                    'utf8',
                ),
            );
            const baseline = await readFile(
                new URL('baseline.sql', directory),
                'utf8',
            );
            if (
                createHash('sha256').update(baseline).digest('hex') !==
                manifest.baselineChecksum
            )
                throw new Error('Changed checksum for baseline.sql');
            const historical = selected.filter((item) => item.number <= 15);
            await sql.transaction(async (tx) => {
                await tx.query(ledgerSql);
                for (const statement of splitSql(baseline))
                    await tx.query(statement);
                for (const item of historical) {
                    await tx.query(
                        'INSERT INTO schema_migrations (migration_name, checksum) VALUES ($1, $2)',
                        [item.name, item.checksum],
                    );
                }
            });
            history.push(
                ...historical.map(({ name, checksum }) => ({ name, checksum })),
            );
            console.log(
                `Applied baseline.sql through 015 (${historical.length} ledger entries)`,
            );
            pending = validateHistory(selected, history);
        }
        for (const item of pending) {
            await applyMigration(sql, item, history);
            console.log(`Applied ${item.name}`);
        }
        if (!pending.length) console.log('No pending migrations');
        await verifyCatalog();
    }
} finally {
    await sql.close();
}
