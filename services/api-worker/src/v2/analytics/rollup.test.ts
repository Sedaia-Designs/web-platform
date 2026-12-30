import { beforeEach, describe, expect, it, vi } from 'vitest';
import { rollUpAnalytics } from './rollup.ts';
import { fetchEventDays, fetchPageDay, fetchStorageDays } from './sources.ts';
import {
    lastRolledDay,
    replaceEventDays,
    replacePageDay,
    upsertStorageDays,
} from './sql.ts';

vi.mock('./sources.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./sources.ts')>()),
    fetchEventDays: vi.fn(),
    fetchPageDay: vi.fn(),
    fetchStorageDays: vi.fn(),
}));
vi.mock('./sql.ts', () => ({
    lastRolledDay: vi.fn(),
    replaceEventDays: vi.fn(),
    replacePageDay: vi.fn(),
    upsertStorageDays: vi.fn(),
}));

const db = { fake: 'client' } as never;
const ZONE = '0123456789abcdef0123456789abcdef';
const NOW = new Date('2026-12-26T10:00:00Z');
const env = {
    R2_ACCOUNT_ID: 'acc',
    CF_ANALYTICS_TOKEN: 'tok',
    ANALYTICS_ZONE_IDS: ZONE,
};
const credentials = { accountId: 'acc', token: 'tok' };

beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(lastRolledDay).mockResolvedValue('2026-12-26');
    vi.mocked(fetchEventDays).mockResolvedValue([]);
    vi.mocked(fetchPageDay).mockResolvedValue({ hosts: [], pages: [] });
    vi.mocked(fetchStorageDays).mockResolvedValue([]);
});

describe('rollUpAnalytics', () => {
    it('skips everything without a token or account', async () => {
        const outcome = await rollUpAnalytics(db, {}, NOW);
        expect(outcome.events.status).toBe('skipped');
        expect(lastRolledDay).not.toHaveBeenCalled();
        expect(fetchEventDays).not.toHaveBeenCalled();
    });

    it('rolls up yesterday and today once caught up', async () => {
        const rows = [
            {
                day: '2026-12-26',
                site: 'docs',
                name: 'a',
                label: '',
                events: 1,
                value: 1,
            },
        ];
        vi.mocked(fetchEventDays).mockResolvedValue(rows);
        const traffic = {
            hosts: [
                {
                    day: '2026-12-25',
                    host: 'sedaia-designs.org',
                    views: 1,
                    visits: 1,
                },
            ],
            pages: [],
        };
        vi.mocked(fetchPageDay).mockResolvedValue(traffic);

        const outcome = await rollUpAnalytics(db, env, NOW);

        const range = { from: '2026-12-25', to: '2026-12-26' };
        expect(fetchEventDays).toHaveBeenCalledWith(credentials, range);
        expect(replaceEventDays).toHaveBeenCalledWith(db, range, rows);
        expect(vi.mocked(fetchPageDay).mock.calls).toEqual([
            [credentials, [ZONE], '2026-12-25'],
            [credentials, [ZONE], '2026-12-26'],
        ]);
        expect(replacePageDay).toHaveBeenCalledWith(db, '2026-12-25', traffic);
        expect(fetchStorageDays).toHaveBeenCalledWith(credentials, range);
        expect(upsertStorageDays).toHaveBeenCalledWith(db, []);
        expect(outcome).toEqual({
            events: { status: 'done', ...range, rows: 1 },
            pages: { status: 'done', ...range, rows: 2 },
            storage: { status: 'done', ...range, rows: 0 },
        });
    });

    it('skips page traffic without zones', async () => {
        const outcome = await rollUpAnalytics(
            db,
            { ...env, ANALYTICS_ZONE_IDS: '' },
            NOW,
        );
        expect(outcome.pages.status).toBe('skipped');
        expect(fetchPageDay).not.toHaveBeenCalled();
        expect(outcome.storage.status).toBe('done');
    });

    it('keeps going when one source fails, writing nothing for it', async () => {
        vi.mocked(fetchEventDays).mockRejectedValue(new Error('403'));
        const outcome = await rollUpAnalytics(db, env, NOW);
        expect(outcome.events).toEqual({ status: 'failed', error: '403' });
        expect(replaceEventDays).not.toHaveBeenCalled();
        expect(outcome.pages.status).toBe('done');
        expect(outcome.storage.status).toBe('done');
    });
});
