/**
 * What the `sedaia_backup` role, which the backups dump as, may do: read every table and
 * sequence in `public` and `admin`, and write nothing.
 *
 * Runs only with TEST_DATABASE_URL set to a migrated local database, as
 * `npx nx run database:test-db` does. Every check is rolled back.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { URL } from 'node:url';
import { connectDatabase } from './pg-client.mjs';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe(
    'sedaia_backup',
    { skip: !databaseUrl && 'TEST_DATABASE_URL is not set' },
    () => {
        let db;

        before(async () => {
            const { hostname } = new URL(databaseUrl);
            if (hostname !== '127.0.0.1' && hostname !== 'localhost') {
                throw new Error(
                    'TEST_DATABASE_URL must point at a local database',
                );
            }
            db = await connectDatabase(databaseUrl);
        });

        after(() => db?.close());

        /** Runs `work` in a transaction that is always rolled back. */
        async function rolledBack(work) {
            await db.query('BEGIN');
            try {
                await work();
            } finally {
                await db.query('ROLLBACK');
            }
        }

        /** Expects "permission denied", leaving the transaction usable. */
        async function refused(statement) {
            await db.query('SAVEPOINT refused');
            await assert.rejects(
                db.query(statement),
                { code: '42501' },
                statement,
            );
            await db.query('ROLLBACK TO SAVEPOINT refused');
        }

        /** The relations of the given `pg_class.relkind`s in both schemas. */
        const relations = (kinds) =>
            db.query(
                `SELECT c.oid, format('%I.%I', n.nspname, c.relname) AS name
                 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                 WHERE n.nspname IN ('public', 'admin') AND c.relkind = ANY($1)
                 ORDER BY name`,
                [kinds],
            );
        /** Tables, partitioned tables, views and materialized views. */
        const tables = () => relations(['r', 'p', 'v', 'm']);
        const sequences = () => relations(['S']);

        test('reads every table and sequence', () =>
            rolledBack(async () => {
                const readable = [...(await tables()), ...(await sequences())];
                const names = readable.map(({ name }) => name);
                assert.ok(names.includes('public.schema_migrations'));
                assert.ok(names.includes('admin.audit_log'));
                assert.ok((await sequences()).length > 0);

                await db.query('SET LOCAL ROLE sedaia_backup');
                for (const { name } of readable) {
                    await assert.doesNotReject(
                        db.query(`SELECT * FROM ${name} LIMIT 1`),
                        name,
                    );
                }
            }));

        test('is refused INSERT, UPDATE and DELETE', () =>
            rolledBack(async () => {
                await db.query('SET LOCAL ROLE sedaia_backup');
                for (const [table, column] of [
                    ['public.schema_migrations', 'checksum'],
                    ['public.project_renders', 'slug'],
                    ['admin.audit_log', 'action'],
                ]) {
                    await refused(`INSERT INTO ${table} DEFAULT VALUES`);
                    await refused(`UPDATE ${table} SET ${column} = ${column}`);
                    await refused(`DELETE FROM ${table}`);
                }
            }));

        test('holds no write privilege on any table, sequence or schema', () =>
            rolledBack(async () => {
                for (const { oid, name } of await tables()) {
                    const [held] = await db.query(
                        `SELECT has_table_privilege('sedaia_backup', $1::oid,
                                    'INSERT, UPDATE, DELETE, TRUNCATE') AS "table",
                                has_any_column_privilege('sedaia_backup', $1::oid,
                                    'INSERT, UPDATE') AS "column"`,
                        [oid],
                    );
                    assert.deepEqual(
                        held,
                        { table: false, column: false },
                        name,
                    );
                }
                for (const { oid, name } of await sequences()) {
                    const [held] = await db.query(
                        `SELECT has_sequence_privilege('sedaia_backup', $1::oid,
                             'USAGE, UPDATE') AS write`,
                        [oid],
                    );
                    assert.equal(held.write, false, name);
                }
                const [schemas] = await db.query(
                    `SELECT has_schema_privilege('sedaia_backup', 'public', 'CREATE') AS public,
                            has_schema_privilege('sedaia_backup', 'admin', 'CREATE') AS admin`,
                );
                assert.deepEqual(schemas, { public: false, admin: false });

                const all = await sequences();
                await db.query('SET LOCAL ROLE sedaia_backup');
                for (const { name } of all) {
                    await refused(`SELECT nextval('${name}')`);
                }
            }));

        test('reads, but does not write, tables the owner adds later', () =>
            rolledBack(async () => {
                await db.query(
                    'CREATE TABLE public.backup_role_probe (id serial PRIMARY KEY)',
                );
                await db.query(
                    `CREATE TABLE admin.backup_role_probe
                         (id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY)`,
                );
                await db.query('SET LOCAL ROLE sedaia_backup');
                for (const schema of ['public', 'admin']) {
                    const table = `${schema}.backup_role_probe`;
                    await db.query(`SELECT * FROM ${table}`);
                    await db.query(`SELECT last_value FROM ${table}_id_seq`);
                    await refused(`INSERT INTO ${table} DEFAULT VALUES`);
                    await refused(`SELECT nextval('${table}_id_seq')`);
                }
            }));

        test('is a member of no role it could inherit writes from', async () => {
            const [role] = await db.query(
                `SELECT count(m.roleid)::int AS memberships
                 FROM pg_roles r LEFT JOIN pg_auth_members m ON m.member = r.oid
                 WHERE r.rolname = 'sedaia_backup'
                 GROUP BY r.oid`,
            );
            assert.deepEqual(role, { memberships: 0 });
        });
    },
);
