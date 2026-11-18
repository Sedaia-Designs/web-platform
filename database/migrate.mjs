import { URL } from 'node:url';
import {
    applyMigration,
    catalogChecks,
    ledgerSql,
    loadMigrations,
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
    const pending = validateHistory(migrations, history);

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
            // A database without a ledger must be empty; it gets every migration from 001.
            const existing = (
                await sql.query(
                    "SELECT EXISTS (SELECT 1 FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'v', 'm', 'p')) AS exists",
                )
            )[0].exists;
            if (existing)
                throw new Error(
                    'A database without a migration ledger must be empty',
                );
            await sql.query(ledgerSql);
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
