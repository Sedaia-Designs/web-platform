import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    ANALYTICS_TOP_PATHS,
    eventsSql,
    fetchEventDays,
    fetchPageDay,
    fetchStorageDays,
    parseEventRows,
    parsePagesData,
    parseStorageData,
    parseZoneIds,
} from './sources.ts';

const credentials = { accountId: 'acc123', token: 'tok' };
const ZONE = '0123456789abcdef0123456789abcdef';

function stubFetch(body: unknown, status = 200) {
    const fetch = vi.fn(
        async () =>
            new Response(JSON.stringify(body), {
                status,
                headers: { 'Content-Type': 'application/json' },
            }),
    );
    vi.stubGlobal('fetch', fetch);
    return fetch;
}

afterEach(() => vi.unstubAllGlobals());

describe('events', () => {
    it('totals production events weighted by their sample interval', () => {
        const sql = eventsSql({ from: '2026-12-20', to: '2026-12-26' });
        expect(sql).toContain('FROM sedaia_events');
        expect(sql).toContain("timestamp >= toDateTime('2026-12-20 00:00:00')");
        expect(sql).toContain("timestamp < toDateTime('2026-12-27 00:00:00')");
        expect(sql).toContain("blob2 = 'production'");
        expect(sql).toContain('SUM(_sample_interval) AS events');
        expect(sql).toContain('SUM(_sample_interval * double1) AS value');
    });

    it('refuses a range that is not made of days', () => {
        expect(() =>
            eventsSql({ from: "2026-12-20'); DROP", to: '2026-12-26' }),
        ).toThrow(RangeError);
    });

    it('parses rows, dropping any the table would refuse', () => {
        expect(
            parseEventRows([
                {
                    day: '2026-12-25 00:00:00',
                    site: 'business',
                    name: 'download',
                    label: 'sacr@1.4.0',
                    events: '12',
                    value: 12,
                },
                {
                    day: '2026-12-25 00:00:00',
                    site: 'nope',
                    name: 'a',
                    label: '',
                    events: 1,
                    value: 1,
                },
                {
                    day: '2026-12-25 00:00:00',
                    site: 'docs',
                    name: 'Bad',
                    label: '',
                    events: 1,
                    value: 1,
                },
                {
                    day: 'x',
                    site: 'docs',
                    name: 'a',
                    label: '',
                    events: 1,
                    value: 1,
                },
            ]),
        ).toEqual([
            {
                day: '2026-12-25',
                site: 'business',
                name: 'download',
                label: 'sacr@1.4.0',
                events: 12,
                value: 12,
            },
        ]);
    });

    it('posts the SQL to the account and reads data', async () => {
        const fetch = stubFetch({
            meta: [],
            data: [
                {
                    day: '2026-12-26 00:00:00',
                    site: 'docs',
                    name: 'a',
                    label: '',
                    events: '3',
                    value: '3',
                },
            ],
            rows: 1,
        });
        const rows = await fetchEventDays(credentials, {
            from: '2026-12-26',
            to: '2026-12-26',
        });
        expect(rows).toHaveLength(1);
        const [url, init] = fetch.mock.calls[0] as unknown as [
            string,
            RequestInit,
        ];
        expect(url).toBe(
            'https://api.cloudflare.com/client/v4/accounts/acc123/analytics_engine/sql',
        );
        expect(init.headers).toMatchObject({ Authorization: 'Bearer tok' });
        expect(String(init.body)).toMatch(/FORMAT JSON$/);
    });

    it('throws when the API refuses', async () => {
        stubFetch({ errors: ['no'] }, 403);
        await expect(
            fetchEventDays(credentials, {
                from: '2026-12-26',
                to: '2026-12-26',
            }),
        ).rejects.toThrow(/answered 403/);
    });
});

describe('pages', () => {
    it('keeps only well-formed zone IDs', () => {
        expect(parseZoneIds(` ${ZONE.toUpperCase()} , nope,,`)).toEqual([ZONE]);
        expect(parseZoneIds(undefined)).toEqual([]);
    });

    it('adds up hosts and paths across zones, dropping unknown hosts', () => {
        const zone = (views: number) => ({
            hosts: [
                {
                    count: views,
                    sum: { visits: 2 },
                    dimensions: { clientRequestHTTPHost: 'sedaia-designs.org' },
                },
                {
                    count: 99,
                    sum: { visits: 9 },
                    dimensions: { clientRequestHTTPHost: 'other.example' },
                },
            ],
            paths: [
                {
                    count: views,
                    sum: { visits: 1 },
                    dimensions: {
                        clientRequestHTTPHost: 'sedaia-designs.org',
                        clientRequestPath: '/',
                    },
                },
            ],
        });
        expect(
            parsePagesData('2026-12-26', {
                viewer: { zones: [zone(5), zone(3)] },
            }),
        ).toEqual({
            hosts: [
                {
                    day: '2026-12-26',
                    host: 'sedaia-designs.org',
                    views: 8,
                    visits: 4,
                },
            ],
            pages: [
                {
                    day: '2026-12-26',
                    host: 'sedaia-designs.org',
                    path: '/',
                    views: 8,
                    visits: 2,
                },
            ],
        });
    });

    it("queries one day's traffic for the production hosts", async () => {
        const fetch = stubFetch({ data: { viewer: { zones: [] } } });
        await fetchPageDay(credentials, [ZONE], '2026-12-26');
        const [url, init] = fetch.mock.calls[0] as unknown as [
            string,
            RequestInit,
        ];
        expect(url).toBe('https://api.cloudflare.com/client/v4/graphql');
        const { variables } = JSON.parse(String(init.body));
        expect(variables).toMatchObject({
            zoneTags: [ZONE],
            start: '2026-12-26T00:00:00Z',
            end: '2026-12-27T00:00:00Z',
            limit: ANALYTICS_TOP_PATHS,
        });
        expect(variables.hosts).toContain('sakura-sedaia.com');
    });

    it('throws on GraphQL errors', async () => {
        stubFetch({ data: null, errors: [{ message: 'zone not authorized' }] });
        await expect(
            fetchPageDay(credentials, [ZONE], '2026-12-26'),
        ).rejects.toThrow('GraphQL: zone not authorized');
    });
});

describe('storage', () => {
    it("keeps each bucket's last reading of each day", () => {
        const reading = (
            bucketName: string,
            datetime: string,
            payloadSize: number,
        ) => ({
            max: { objectCount: 10, payloadSize, metadataSize: 5 },
            dimensions: { bucketName, datetime },
        });
        expect(
            parseStorageData({
                viewer: {
                    accounts: [
                        {
                            r2StorageAdaptiveGroups: [
                                reading('assets', '2026-12-25T23:00:00Z', 300),
                                reading('assets', '2026-12-25T01:00:00Z', 100),
                                reading('assets', '2026-12-26T01:00:00Z', 400),
                                reading('backups', '2026-12-26T02:00:00Z', -1),
                            ],
                        },
                    ],
                },
            }),
        ).toEqual([
            {
                day: '2026-12-25',
                bucket: 'assets',
                payloadBytes: 300,
                metadataBytes: 5,
                objects: 10,
            },
            {
                day: '2026-12-26',
                bucket: 'assets',
                payloadBytes: 400,
                metadataBytes: 5,
                objects: 10,
            },
        ]);
    });

    it('queries the account over the whole range', async () => {
        const fetch = stubFetch({ data: { viewer: { accounts: [] } } });
        await fetchStorageDays(credentials, {
            from: '2026-12-01',
            to: '2026-12-26',
        });
        const [, init] = fetch.mock.calls[0] as unknown as [
            string,
            RequestInit,
        ];
        expect(JSON.parse(String(init.body)).variables).toEqual({
            accountTag: 'acc123',
            start: '2026-12-01T00:00:00Z',
            end: '2026-12-26T23:59:59Z',
        });
    });
});
