// Lists the migration files production hasn't applied: those past production's ledger
// (production-ledger.mjs). Exits 1 when there are any, so CI holds the API deploy back until the
// schema it needs is in production, and 2 when an applied file no longer matches the ledger.
//
//   node database/pending-migrations.mjs

import { loadMigrations } from './migrations.mjs';
import { productionLedger } from './production-ledger.mjs';

const migrations = await loadMigrations(new URL('./', import.meta.url));

const changed = productionLedger.filter(
    ([name, checksum], index) =>
        migrations[index]?.name !== name ||
        migrations[index]?.checksum !== checksum,
);
if (changed.length) {
    console.error(
        `Applied migrations differ from production's ledger: ${changed.map(([name]) => name).join(', ')}`,
    );
    process.exit(2);
}

const pending = migrations.slice(productionLedger.length);
if (pending.length) {
    console.error(
        `Pending migrations, not in production's ledger: ${pending.map(({ name }) => name).join(', ')}`,
    );
    process.exit(1);
}
console.log(
    `No pending migrations; production is at ${productionLedger.at(-1)[0]}`,
);
