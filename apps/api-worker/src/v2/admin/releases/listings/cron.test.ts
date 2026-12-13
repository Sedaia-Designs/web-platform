// Specs for the cron trigger's listing sync: which results are written, audited and purged.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { purgeCache } from '~/lib/cache-purge.ts';
import { writeSyncFailure, writeSyncSuccess, type SyncWrite } from './sql';
import { listDueListings, type DueListing } from './sql';
import { syncListings } from './sync';
import { syncDueListings } from './cron';
import { writeAudit } from '../../lib/sql.ts';

vi.mock('~/lib/cache-purge.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('~/lib/cache-purge.ts')>()),
    purgeCache: vi.fn(),
}));
vi.mock('../../lib/sql.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../lib/sql.ts')>()),
    writeAudit: vi.fn(),
}));
vi.mock('./sql', () => ({
    listDueListings: vi.fn(),
    writeSyncSuccess: vi.fn(),
    writeSyncFailure: vi.fn(),
}));
vi.mock('./sync', () => ({ syncListings: vi.fn() }));

const db = { fake: 'client' } as never;
const env = {};

const DUE: DueListing = {
    id: 'listing-1',
    projectSlug: 'blender-development',
    platform: 'jetbrains-marketplace',
    fields: { pluginId: '33424' },
    identity: '33424',
    branchKeys: ['beta', 'canary'],
    updatedAt: '2026-12-13 10:00:00.123456+00',
};

const SUCCESS = {
    ok: true as const,
    snapshot: { name: 'Blender Development' },
    pageUrl: 'https://plugins.jetbrains.com/plugin/33424-blender-development',
    state: 'live' as const,
};

function written(overrides: Partial<SyncWrite> = {}): SyncWrite {
    return {
        snapshotChanged: false,
        oldState: 'pending',
        state: 'pending',
        oldPageUrl: SUCCESS.pageUrl,
        pageUrl: SUCCESS.pageUrl,
        catalogChanged: false,
        ...overrides,
    };
}

function audits() {
    return vi.mocked(writeAudit).mock.calls.map((call) => call[1]);
}

beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(listDueListings).mockResolvedValue([DUE]);
    vi.mocked(purgeCache).mockResolvedValue({ status: 'purged' });
});

describe('syncDueListings', () => {
    it('lists due listings by the sync interval and batch', async () => {
        vi.mocked(listDueListings).mockResolvedValue([]);

        await syncDueListings(db, env);

        expect(listDueListings).toHaveBeenCalledWith(db, '6 hours', 50);
        expect(syncListings).not.toHaveBeenCalled();
        expect(purgeCache).not.toHaveBeenCalled();
    });

    it('writes an unchanged success without an audit or a purge', async () => {
        vi.mocked(syncListings).mockResolvedValue(new Map([[DUE.id, SUCCESS]]));
        vi.mocked(writeSyncSuccess).mockResolvedValue(written());

        await syncDueListings(db, env);

        expect(writeSyncSuccess).toHaveBeenCalledWith(db, DUE, SUCCESS);
        expect(audits()).toEqual([]);
        expect(purgeCache).not.toHaveBeenCalled();
    });

    it('audits a changed snapshot and purges the project catalog when it shows', async () => {
        vi.mocked(syncListings).mockResolvedValue(new Map([[DUE.id, SUCCESS]]));
        vi.mocked(writeSyncSuccess).mockResolvedValue(
            written({
                snapshotChanged: true,
                state: 'live',
                catalogChanged: true,
            }),
        );

        await syncDueListings(db, env);

        expect(audits()).toEqual([
            expect.objectContaining({
                username: 'cron',
                action: 'release_listing.sync',
                result: 'success',
                details: {
                    id: DUE.id,
                    project: 'blender-development',
                    platform: 'jetbrains-marketplace',
                    identity: '33424',
                    state: { old: 'pending', new: 'live' },
                },
            }),
        ]);
        expect(purgeCache).toHaveBeenCalledWith(env, {
            tags: ['catalog-releases-blender-development'],
            keys: [],
        });
    });

    it('audits a changed snapshot of a listing the catalog does not show without a purge', async () => {
        vi.mocked(syncListings).mockResolvedValue(new Map([[DUE.id, SUCCESS]]));
        vi.mocked(writeSyncSuccess).mockResolvedValue(
            written({ snapshotChanged: true }),
        );

        await syncDueListings(db, env);

        expect(audits()).toHaveLength(1);
        expect(purgeCache).not.toHaveBeenCalled();
    });

    it('records a failure, marking a gone listing for unavailable', async () => {
        vi.mocked(syncListings).mockResolvedValue(
            new Map([
                [
                    DUE.id,
                    {
                        ok: false,
                        reason: 'not_found',
                        message: 'answered 404',
                    },
                ],
            ]),
        );
        vi.mocked(writeSyncFailure).mockResolvedValue(
            written({
                oldState: 'live',
                state: 'unavailable',
                catalogChanged: true,
            }),
        );

        await syncDueListings(db, env);

        expect(writeSyncFailure).toHaveBeenCalledWith(db, DUE, {
            message: 'answered 404',
            gone: true,
        });
        expect(audits()).toEqual([
            expect.objectContaining({
                result: 'failure',
                details: expect.objectContaining({
                    reason: 'not_found',
                    message: 'answered 404',
                    state: { old: 'live', new: 'unavailable' },
                }),
            }),
        ]);
        expect(purgeCache).toHaveBeenCalledWith(env, {
            tags: ['catalog-releases-blender-development'],
            keys: [],
        });
    });

    it('keeps the state on any other failure', async () => {
        vi.mocked(syncListings).mockResolvedValue(
            new Map([
                [
                    DUE.id,
                    {
                        ok: false,
                        reason: 'http_error',
                        message: 'answered 503',
                    },
                ],
            ]),
        );
        vi.mocked(writeSyncFailure).mockResolvedValue(written());

        await syncDueListings(db, env);

        expect(writeSyncFailure).toHaveBeenCalledWith(db, DUE, {
            message: 'answered 503',
            gone: false,
        });
        expect(audits()[0].details).not.toHaveProperty('state');
        expect(purgeCache).not.toHaveBeenCalled();
    });

    it('skips a listing edited while it synced', async () => {
        vi.mocked(syncListings).mockResolvedValue(
            new Map([
                [DUE.id, { ok: false, reason: 'http_error', message: '' }],
            ]),
        );
        vi.mocked(writeSyncFailure).mockResolvedValue(null);

        await syncDueListings(db, env);

        expect(audits()).toEqual([]);
        expect(purgeCache).not.toHaveBeenCalled();
    });
});
