import { readFile } from 'node:fs/promises';
import { URL } from 'node:url';
import {
    applyMigration,
    catalogChecks,
    ledgerSql,
    loadMigrations,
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
const directory = new URL('./', import.meta.url);
if (!['check', 'apply', 'verify-catalog'].includes(command))
    throw new Error('Use check, apply, or verify-catalog');
const migrations = await loadMigrations(directory);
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
    let pending = validateHistory(migrations, history);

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
    } else {
        if (option('--approved') !== 'apply')
            throw new Error('Explicit --approved apply is required');
        if (!ledgerExists) {
            // A database without a ledger must be empty; it gets baseline.sql in place of 001–015.
            const existing = (
                await sql.query(
                    "SELECT EXISTS (SELECT 1 FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'v', 'm', 'p')) AS exists",
                )
            )[0].exists;
            if (existing)
                throw new Error(
                    'A database without a migration ledger must be empty',
                );
            const baseline = await readFile(
                new URL('baseline.sql', directory),
                'utf8',
            );
            const historical = migrations.filter((item) => !item.statements);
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
                `Applied baseline.sql (${historical.length} ledger entries)`,
            );
            pending = validateHistory(migrations, history);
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
