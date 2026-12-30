// Spec for the analytics rollup tables: the rollup's writes (./sql.ts) and the admin reads
// (../admin/analytics/sql.ts) against a real PostgreSQL with every migration applied, run as the
// role production's Hyperdrive uses so its grants are checked.
//
// Runs only with TEST_DATABASE_URL set to a local database, as `npx nx run api-worker:test-db`
// does; `test` skips it. Its rows are all in 2001, far from any real rollup, and removed
// afterwards.
import { Client } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { readEvents, readPages, readStorage } from '../admin/analytics/sql.ts';
import {
    lastRolledDay,
    replaceEventDays,
    replacePageDay,
    upsertStorageDays,
} from './sql.ts';

// region Setup
const DATABASE_URL = process.env.TEST_DATABASE_URL;
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1', '[::1]'];
const CHECK_VIOLATION = '23514';
const TABLES = [
    'analytics_events_daily',
    'analytics_hosts_daily',
    'analytics_pages_daily',
    'analytics_storage_daily',
];

let owner: Client;
let admin: Client;

beforeAll(async () => {
    if (!DATABASE_URL) return;
    if (!LOCAL_HOSTS.includes(new URL(DATABASE_URL).hostname)) {
        throw new Error('TEST_DATABASE_URL must point at a local database');
    }
    owner = new Client({ connectionString: DATABASE_URL });
    await owner.connect();
    const adminUrl = new URL(DATABASE_URL);
    adminUrl.searchParams.set('options', '-c role=sedaia_admin_api');
    admin = new Client({ connectionString: adminUrl.toString() });
    await admin.connect();
});

afterEach(async () => {
    if (!owner) return;
    for (const table of TABLES)
        await owner.query(
            `DELETE FROM admin.${table} WHERE day BETWEEN '2001-01-01' AND '2001-12-31'`,
        );
});

afterAll(async () => {
    if (!owner) return;
    await admin.end();
    await owner.end();
});

const event = (day: string, name: string, events: number, label = '') => ({
    day,
    site: 'business',
    name,
    label,
    events,
    value: events * 2,
});
// endregion

describe.skipIf(!DATABASE_URL)('analytics rollups', () => {
    it('replaces the days a rollup covers and keeps the others', async () => {
        await replaceEventDays(
            admin,
            { from: '2001-01-01', to: '2001-01-02' },
            [
                event('2001-01-01', 'download', 5, 'sacr@1.0.0'),
                event('2001-01-02', 'download', 1, 'sacr@1.0.0'),
            ],
        );
        // A later run covers the 2nd and 3rd: the 1st stays, the 2nd is replaced
        await replaceEventDays(
            admin,
            { from: '2001-01-02', to: '2001-01-03' },
            [
                event('2001-01-02', 'download', 4, 'sacr@1.0.0'),
                event('2001-01-03', 'click', 2),
            ],
        );

        const result = await readEvents(admin, {
            from: '2001-01-01',
            to: '2001-01-04',
        });
        expect(result.daily).toEqual([
            { day: '2001-01-01', events: 5, value: 10 },
            { day: '2001-01-02', events: 4, value: 8 },
            { day: '2001-01-03', events: 2, value: 4 },
            { day: '2001-01-04', events: 0, value: 0 },
        ]);
        expect(result.totals).toEqual([
            {
                site: 'business',
                name: 'download',
                label: 'sacr@1.0.0',
                events: 9,
                value: 18,
            },
            { site: 'business', name: 'click', label: '', events: 2, value: 4 },
        ]);
        expect(result.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

        const filtered = await readEvents(admin, {
            from: '2001-01-01',
            to: '2001-01-04',
            name: 'click',
        });
        expect(filtered.totals).toHaveLength(1);
        expect(filtered.daily.map((day) => day.events)).toEqual([0, 0, 2, 0]);
    });

    it('answers the last day rolled up as text', async () => {
        await replaceEventDays(
            admin,
            { from: '2001-06-01', to: '2001-06-01' },
            [event('2001-06-01', 'a', 1)],
        );
        // Real rollups may hold later days, so only check the type and shape here
        const day = await lastRolledDay(admin, 'analytics_events_daily');
        expect(day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    it("replaces a day's host and path traffic together", async () => {
        const day = '2001-02-01';
        await replacePageDay(admin, day, {
            hosts: [{ day, host: 'sedaia-designs.org', views: 10, visits: 4 }],
            pages: [
                {
                    day,
                    host: 'sedaia-designs.org',
                    path: '/',
                    views: 7,
                    visits: 3,
                },
                {
                    day,
                    host: 'sedaia-designs.org',
                    path: '/old',
                    views: 3,
                    visits: 1,
                },
            ],
        });
        await replacePageDay(admin, day, {
            hosts: [{ day, host: 'sedaia-designs.org', views: 12, visits: 5 }],
            pages: [
                {
                    day,
                    host: 'sedaia-designs.org',
                    path: '/',
                    views: 12,
                    visits: 5,
                },
            ],
        });

        const result = await readPages(admin, { from: day, to: day });
        expect(result.daily).toEqual([{ day, views: 12, visits: 5 }]);
        expect(result.topPaths).toEqual([
            { host: 'sedaia-designs.org', path: '/', views: 12, visits: 5 },
        ]);
        const other = await readPages(admin, {
            from: day,
            to: day,
            hosts: ['sakura-sedaia.com'],
        });
        expect(other.daily).toEqual([{ day, views: 0, visits: 0 }]);
        expect(other.topPaths).toEqual([]);
    });

    it("upserts storage readings and answers each bucket's latest", async () => {
        const reading = (
            day: string,
            bucket: string,
            payloadBytes: number,
        ) => ({
            day,
            bucket,
            payloadBytes,
            metadataBytes: 1,
            objects: 2,
        });
        await upsertStorageDays(admin, [
            reading('2001-03-01', 'assets', 100),
            reading('2001-03-02', 'assets', 150),
            reading('2001-03-01', 'backups', 50),
        ]);
        await upsertStorageDays(admin, [reading('2001-03-02', 'assets', 175)]);

        const result = await readStorage(admin, {
            from: '2001-03-01',
            to: '2001-03-31',
        });
        expect(
            result.daily.map((row) => [row.day, row.bucket, row.payloadBytes]),
        ).toEqual([
            ['2001-03-01', 'assets', 100],
            ['2001-03-01', 'backups', 50],
            ['2001-03-02', 'assets', 175],
        ]);
        expect(result.latest).toEqual([
            reading('2001-03-02', 'assets', 175),
            reading('2001-03-01', 'backups', 50),
        ]);
    });

    it('refuses rows that break the checks', async () => {
        await expect(
            replaceEventDays(admin, { from: '2001-04-01', to: '2001-04-01' }, [
                { ...event('2001-04-01', 'Bad Name', 1) },
            ]),
        ).rejects.toMatchObject({ code: CHECK_VIOLATION });
        await expect(
            upsertStorageDays(admin, [
                {
                    day: '2001-04-01',
                    bucket: 'x',
                    payloadBytes: -1,
                    metadataBytes: 0,
                    objects: 0,
                },
            ]),
        ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    });
});
