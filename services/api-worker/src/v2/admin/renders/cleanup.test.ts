// Specs for the cron trigger's render cleanup: abandoned creates are scheduled for deletion, and
// renders whose time has passed lose their R2 folders and then their rows.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { writeAudit } from '../lib/sql.ts';
import {
    deleteFolder,
    purgeDueRenders,
    scheduleAbandonedCreates,
} from './cleanup.ts';
import {
    listDueRenders,
    listStaleUnpublished,
    markPurgeFailed,
    purgeRender,
    scheduleAbandoned,
} from './sql.ts';

vi.mock('../lib/sql.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/sql.ts')>()),
    writeAudit: vi.fn(),
}));
vi.mock('./sql.ts', () => ({
    listDueRenders: vi.fn(),
    listStaleUnpublished: vi.fn(),
    markPurgeFailed: vi.fn(),
    purgeRender: vi.fn(),
    scheduleAbandoned: vi.fn(),
}));

const db = { fake: 'client' } as never;
const ID = '59ff6ab1-f97e-4f25-a894-4c7f0e6713d8';
const OTHER_ID = '0b9e8f0e-3c55-4d43-8f43-5a0f2f6f0c11';

const bucket = {
    head: vi.fn(),
    list: vi.fn(),
    delete: vi.fn(),
};
const r2 = bucket as unknown as R2Bucket;

beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});

function audits() {
    return vi.mocked(writeAudit).mock.calls.map((call) => call[1]);
}

/** A bucket listing that answers `keys` for the prefix asked, in one page. */
function listing(keys: string[]) {
    bucket.list.mockImplementation(async ({ prefix }: { prefix: string }) => ({
        objects: keys
            .filter((key) => key.startsWith(prefix))
            .map((key) => ({ key })),
        truncated: false,
    }));
}

describe('scheduleAbandonedCreates', () => {
    it('schedules a stale unpublished render without its staged image, and skips one with it', async () => {
        vi.mocked(listStaleUnpublished).mockResolvedValue([
            { id: ID, originalImage: 'lost.png' },
            { id: OTHER_ID, originalImage: 'kept.png' },
        ]);
        bucket.head.mockImplementation(async (key: string) =>
            key.includes(OTHER_ID) ? {} : null,
        );
        vi.mocked(scheduleAbandoned).mockResolvedValue(true);

        await scheduleAbandonedCreates(db, r2);

        expect(listStaleUnpublished).toHaveBeenCalledWith(db, '1 day');
        expect(bucket.head).toHaveBeenCalledWith(
            `staging/renders/${ID}/lost.png`,
        );
        expect(scheduleAbandoned).toHaveBeenCalledTimes(1);
        expect(scheduleAbandoned).toHaveBeenCalledWith(
            db,
            ID,
            '1 day',
            '1 day',
        );
        expect(audits()).toEqual([
            expect.objectContaining({
                action: 'render.delete',
                result: 'success',
                username: 'cron',
                details: { id: ID, reason: 'abandoned' },
            }),
        ]);
    });

    it('records nothing when the render changed before it could be scheduled', async () => {
        vi.mocked(listStaleUnpublished).mockResolvedValue([
            { id: ID, originalImage: 'lost.png' },
        ]);
        bucket.head.mockResolvedValue(null);
        vi.mocked(scheduleAbandoned).mockResolvedValue(false);

        await scheduleAbandonedCreates(db, r2);

        expect(writeAudit).not.toHaveBeenCalled();
    });
});

describe('purgeDueRenders', () => {
    describe('cache purge', () => {
        const env = {
            ASSETS_ORIGIN: 'https://assets.sedaia-designs.org',
            CF_ZONE_ID: 'zone',
            CF_CACHE_PURGE_TOKEN: 'token',
        };
        const fetchMock = vi.fn();
        const bodies = () =>
            fetchMock.mock.calls.map(([, init]) =>
                JSON.parse((init as RequestInit).body as string),
            );

        beforeEach(() => {
            vi.stubGlobal('fetch', fetchMock);
            fetchMock.mockImplementation(async () =>
                Response.json({ success: true }),
            );
        });

        afterEach(() => vi.unstubAllGlobals());

        it("purges the catalog's tag and the removed CDN URLs once, after the batch", async () => {
            vi.mocked(listDueRenders).mockResolvedValue([
                { id: ID, slug: 'camping', basePath: '/2026/renders/camping/' },
                { id: OTHER_ID, slug: 'draft', basePath: null },
            ]);
            listing([
                'creations/2026/renders/camping/preview.webp',
                `staging/renders/${OTHER_ID}/draft.png`,
            ]);
            vi.mocked(purgeRender).mockResolvedValue(true);

            await purgeDueRenders(db, r2, env);

            expect(bodies()).toEqual([
                { tags: ['catalog-renders'] },
                {
                    files: [
                        'https://assets.sedaia-designs.org/creations/2026/renders/camping/preview.webp',
                    ],
                },
            ]);
        });

        it('purges nothing when only staging files went', async () => {
            vi.mocked(listDueRenders).mockResolvedValue([
                { id: OTHER_ID, slug: 'draft', basePath: null },
            ]);
            listing([`staging/renders/${OTHER_ID}/draft.png`]);
            vi.mocked(purgeRender).mockResolvedValue(true);

            await purgeDueRenders(db, r2, env);

            expect(fetchMock).not.toHaveBeenCalled();
        });

        it('audits a failed purge under cron', async () => {
            vi.mocked(listDueRenders).mockResolvedValue([
                { id: ID, slug: 'camping', basePath: '/2026/renders/camping/' },
            ]);
            listing(['creations/2026/renders/camping/preview.webp']);
            vi.mocked(purgeRender).mockResolvedValue(true);
            fetchMock.mockRejectedValue(new Error('network down'));

            await purgeDueRenders(db, r2, env);

            expect(audits().at(-1)).toMatchObject({
                username: 'cron',
                action: 'catalog.cache.purge',
                result: 'failure',
                details: {
                    tags: ['catalog-renders'],
                    keys: ['creations/2026/renders/camping/preview.webp'],
                    message: 'network down',
                },
            });
        });
    });

    it("deletes a published render's staging and CDN folders, then its row", async () => {
        vi.mocked(listDueRenders).mockResolvedValue([
            { id: ID, slug: 'camping', basePath: '/2026/renders/camping/' },
        ]);
        listing([
            'creations/2026/renders/camping/camping.png',
            'creations/2026/renders/camping/preview.webp',
            'creations/2026/renders/camping/thumbnail.webp',
            'creations/2026/renders/camping-two/camping-two.png',
        ]);
        vi.mocked(purgeRender).mockResolvedValue(true);

        await purgeDueRenders(db, r2);

        expect(bucket.list).toHaveBeenCalledWith({
            prefix: `staging/renders/${ID}/`,
            cursor: undefined,
        });
        expect(bucket.delete).toHaveBeenCalledTimes(1);
        expect(bucket.delete).toHaveBeenCalledWith([
            'creations/2026/renders/camping/camping.png',
            'creations/2026/renders/camping/preview.webp',
            'creations/2026/renders/camping/thumbnail.webp',
        ]);
        expect(purgeRender).toHaveBeenCalledWith(db, ID);
        expect(markPurgeFailed).not.toHaveBeenCalled();
        expect(audits()).toEqual([
            expect.objectContaining({
                action: 'render.purge',
                result: 'success',
                details: expect.objectContaining({
                    id: ID,
                    objects: 3,
                    purged: true,
                }),
            }),
        ]);
    });

    it("deletes only an unpublished render's staging folder", async () => {
        vi.mocked(listDueRenders).mockResolvedValue([
            { id: ID, slug: 'camping', basePath: null },
        ]);
        listing([`staging/renders/${ID}/camping.png`]);
        vi.mocked(purgeRender).mockResolvedValue(true);

        await purgeDueRenders(db, r2);

        expect(bucket.list).toHaveBeenCalledTimes(1);
        expect(bucket.delete).toHaveBeenCalledWith([
            `staging/renders/${ID}/camping.png`,
        ]);
        expect(purgeRender).toHaveBeenCalledWith(db, ID);
    });

    it('keeps the row when R2 fails, and goes on to the next render', async () => {
        vi.mocked(listDueRenders).mockResolvedValue([
            { id: ID, slug: 'camping', basePath: null },
            { id: OTHER_ID, slug: 'other', basePath: null },
        ]);
        bucket.list.mockImplementation(
            async ({ prefix }: { prefix: string }) => {
                if (prefix.includes(ID)) throw new Error('R2 is down');
                return { objects: [], truncated: false };
            },
        );
        vi.mocked(purgeRender).mockResolvedValue(true);

        await purgeDueRenders(db, r2);

        expect(purgeRender).not.toHaveBeenCalledWith(db, ID);
        expect(purgeRender).toHaveBeenCalledWith(db, OTHER_ID);
        expect(markPurgeFailed).toHaveBeenCalledTimes(1);
        expect(markPurgeFailed).toHaveBeenCalledWith(db, ID);
        expect(audits()).toEqual([
            expect.objectContaining({
                result: 'failure',
                details: expect.objectContaining({
                    id: ID,
                    reason: 'r2_error',
                }),
            }),
            expect.objectContaining({ result: 'success' }),
        ]);
    });
});

describe('deleteFolder', () => {
    it('follows the listing cursor until every page is deleted', async () => {
        bucket.list
            .mockResolvedValueOnce({
                objects: [{ key: `staging/renders/${ID}/a.png` }],
                truncated: true,
                cursor: 'next',
            })
            .mockResolvedValueOnce({
                objects: [{ key: `staging/renders/${ID}/preview.webp` }],
                truncated: false,
            });

        const deleted = await deleteFolder(r2, `staging/renders/${ID}/`);

        expect(deleted).toBe(2);
        expect(bucket.list).toHaveBeenLastCalledWith({
            prefix: `staging/renders/${ID}/`,
            cursor: 'next',
        });
        expect(bucket.delete).toHaveBeenCalledTimes(2);
    });

    it.each([
        '',
        'creations/',
        'creations/2026/',
        'creations/2026/renders/',
        'staging/renders/',
        'staging/renders/not-an-id/',
        'creations/2026/renders/camping',
    ])('refuses %j, which is not one render folder', async (folder) => {
        await expect(deleteFolder(r2, folder)).rejects.toThrow(
            'not a render folder',
        );
        expect(bucket.list).not.toHaveBeenCalled();
    });
});
