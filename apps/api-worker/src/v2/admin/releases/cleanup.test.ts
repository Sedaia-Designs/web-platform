// Specs for the cron trigger's release cleanup: due releases and builds lose their files and
// rows, failing ones are marked, and abandoned uploads are cleared.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { purgeCache } from '~/lib/cache-purge.ts';
import { writeAudit } from '../lib/sql.ts';
import {
    cleanUpReleases,
    clearAbandonedUploads,
    purgeDueBuilds,
    purgeDueReleases,
} from './cleanup.ts';
import {
    claimExpiredUpload,
    listDueBuilds,
    listDueReleases,
    listExpiredUploads,
    markBuildPurgeFailed,
    markReleasePurgeFailed,
    purgeBuildRow,
    purgeReleaseRow,
    type DueBuildRow,
    type DueRelease,
} from './sql.ts';

vi.mock('~/lib/cache-purge.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('~/lib/cache-purge.ts')>()),
    purgeCache: vi.fn(),
}));
vi.mock('../lib/sql.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/sql.ts')>()),
    writeAudit: vi.fn(),
}));
vi.mock('./sql.ts', () => ({
    claimExpiredUpload: vi.fn(),
    listDueBuilds: vi.fn(),
    listDueReleases: vi.fn(),
    listExpiredUploads: vi.fn(),
    markBuildPurgeFailed: vi.fn(),
    markReleasePurgeFailed: vi.fn(),
    purgeBuildRow: vi.fn(),
    purgeReleaseRow: vi.fn(),
}));

const db = { fake: 'client' } as never;
const RELEASE_ID = '33333333-3333-4333-8333-333333333333';
const OTHER_RELEASE = '77777777-7777-4777-8777-777777777777';
const PACK_ID = '44444444-4444-4444-8444-444444444444';
const LITE_ID = '55555555-5555-4555-8555-555555555555';
const UPLOAD_ID = '66666666-6666-4666-8666-666666666666';
const PACK_PATH = 'blender/sakura-character-rig/release/R7/7.4.1/Pack.blend';

let objects: Set<string>;
const bucket = { list: vi.fn(), delete: vi.fn() };
const r2 = bucket as unknown as R2Bucket;

beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    objects = new Set();
    bucket.list.mockImplementation(async ({ prefix }: { prefix: string }) => ({
        objects: [...objects]
            .filter((key) => key.startsWith(prefix))
            .map((key) => ({ key })),
        truncated: false,
    }));
    bucket.delete.mockImplementation(async (keys: string | string[]) => {
        for (const key of [keys].flat()) objects.delete(key);
    });
    vi.mocked(listDueReleases).mockResolvedValue([]);
    vi.mocked(listDueBuilds).mockResolvedValue([]);
    vi.mocked(listExpiredUploads).mockResolvedValue([]);
    vi.mocked(purgeCache).mockResolvedValue({ status: 'purged' });
});

function audits() {
    return vi.mocked(writeAudit).mock.calls.map((call) => call[1]);
}

function buildRow(overrides: Partial<DueBuildRow> = {}): DueBuildRow {
    return {
        id: PACK_ID,
        release_id: RELEASE_ID,
        file_name: 'Pack.blend',
        cdn_path: null,
        published_at: null,
        ...overrides,
    };
}

function dueRelease(overrides: Partial<DueRelease> = {}): DueRelease {
    return {
        id: RELEASE_ID,
        projectSlug: 'sakura-character-rig',
        row: { id: RELEASE_ID, version: '7.4.1', branch_key: 'release' },
        builds: [buildRow()],
        ...overrides,
    };
}

describe('purgeDueReleases', () => {
    it("removes each build's staging folder and CDN file, then the row, with the whole row audited", async () => {
        const builds = [
            buildRow({ cdn_path: PACK_PATH, published_at: 'x' }),
            buildRow({ id: LITE_ID, file_name: 'Lite.blend' }),
        ];
        vi.mocked(listDueReleases).mockResolvedValue([dueRelease({ builds })]);
        vi.mocked(purgeReleaseRow).mockResolvedValue(true);
        objects = new Set([
            `staging/releases/${LITE_ID}/Lite.blend`,
            `staging/releases/${LITE_ID}/renamed.blend`,
            `downloads/${PACK_PATH}`,
            'downloads/other.zip',
        ]);

        const result = await purgeDueReleases(db, r2);

        expect(listDueReleases).toHaveBeenCalledWith(db, 25);
        expect(objects).toEqual(new Set(['downloads/other.zip']));
        expect(purgeReleaseRow).toHaveBeenCalledWith(db, RELEASE_ID);
        expect(result.projects).toEqual(['sakura-character-rig']);
        expect(result.removed).toContain(`downloads/${PACK_PATH}`);
        expect(audits()).toEqual([
            expect.objectContaining({
                action: 'release.purge',
                username: 'cron',
                result: 'success',
                details: expect.objectContaining({
                    id: RELEASE_ID,
                    row: dueRelease().row,
                    builds,
                    objects: 3,
                    purged: true,
                }),
            }),
        ]);
    });

    it('marks a release whose files fail and goes on to the next, in the order listed', async () => {
        vi.mocked(listDueReleases).mockResolvedValue([
            dueRelease(),
            dueRelease({
                id: OTHER_RELEASE,
                builds: [buildRow({ id: LITE_ID, release_id: OTHER_RELEASE })],
            }),
        ]);
        bucket.list.mockImplementation(
            async ({ prefix }: { prefix: string }) => {
                if (prefix.includes(PACK_ID)) throw new Error('R2 is down');
                return { objects: [], truncated: false };
            },
        );
        vi.mocked(purgeReleaseRow).mockResolvedValue(true);

        await purgeDueReleases(db, r2);

        expect(purgeReleaseRow).not.toHaveBeenCalledWith(db, RELEASE_ID);
        expect(purgeReleaseRow).toHaveBeenCalledWith(db, OTHER_RELEASE);
        expect(markReleasePurgeFailed).toHaveBeenCalledExactlyOnceWith(
            db,
            RELEASE_ID,
        );
        expect(audits()).toEqual([
            expect.objectContaining({
                result: 'failure',
                details: expect.objectContaining({
                    id: RELEASE_ID,
                    reason: 'r2_error',
                }),
            }),
            expect.objectContaining({ result: 'success' }),
        ]);
    });

    it('purges no catalog for a release that was never published', async () => {
        vi.mocked(listDueReleases).mockResolvedValue([dueRelease()]);
        vi.mocked(purgeReleaseRow).mockResolvedValue(true);

        const result = await purgeDueReleases(db, r2);

        expect(result.projects).toEqual([]);
    });
});

describe('purgeDueBuilds', () => {
    it("removes a due build's files and row, auditing its whole row", async () => {
        const row = buildRow({ cdn_path: PACK_PATH, published_at: 'x' });
        vi.mocked(listDueBuilds).mockResolvedValue([
            { id: PACK_ID, projectSlug: 'sakura-character-rig', row },
        ]);
        vi.mocked(purgeBuildRow).mockResolvedValue(true);
        objects = new Set([`downloads/${PACK_PATH}`]);

        const result = await purgeDueBuilds(db, r2);

        expect(objects.size).toBe(0);
        expect(purgeBuildRow).toHaveBeenCalledWith(db, PACK_ID);
        expect(result.projects).toEqual(['sakura-character-rig']);
        expect(audits()).toMatchObject([
            {
                action: 'release.purge',
                result: 'success',
                details: { id: RELEASE_ID, buildId: PACK_ID, build: row },
            },
        ]);
    });

    it('marks a build whose files fail', async () => {
        vi.mocked(listDueBuilds).mockResolvedValue([
            {
                id: PACK_ID,
                projectSlug: 'sakura-character-rig',
                row: buildRow(),
            },
        ]);
        bucket.list.mockRejectedValue(new Error('R2 is down'));

        await purgeDueBuilds(db, r2);

        expect(purgeBuildRow).not.toHaveBeenCalled();
        expect(markBuildPurgeFailed).toHaveBeenCalledWith(db, PACK_ID);
    });
});

describe('clearAbandonedUploads', () => {
    const key = `staging/releases/${PACK_ID}/Pack.blend`;

    beforeEach(() => {
        objects = new Set([key]);
        vi.mocked(listExpiredUploads).mockResolvedValue([
            { id: UPLOAD_ID, key },
        ]);
    });

    it("removes an abandoned upload's row, then its object", async () => {
        vi.mocked(claimExpiredUpload).mockResolvedValue({ verified: false });

        await clearAbandonedUploads(db, r2);

        expect(listExpiredUploads).toHaveBeenCalledWith(db, 100);
        expect(claimExpiredUpload).toHaveBeenCalledWith(db, UPLOAD_ID);
        expect(objects.has(key)).toBe(false);
        expect(audits()).toMatchObject([
            {
                action: 'release_build.upload',
                result: 'success',
                details: {
                    stage: 'abandoned',
                    uploadId: UPLOAD_ID,
                    objectRemoved: true,
                },
            },
        ]);
    });

    it('keeps the object a verified build still points at', async () => {
        vi.mocked(claimExpiredUpload).mockResolvedValue({ verified: true });

        await clearAbandonedUploads(db, r2);

        expect(objects.has(key)).toBe(true);
        expect(audits()).toMatchObject([{ details: { objectRemoved: false } }]);
    });

    it('leaves the object when a newer upload took the row meanwhile', async () => {
        vi.mocked(claimExpiredUpload).mockResolvedValue(null);

        await clearAbandonedUploads(db, r2);

        expect(objects.has(key)).toBe(true);
        expect(bucket.delete).not.toHaveBeenCalled();
        expect(audits()).toEqual([]);
    });

    it('audits a failed object delete', async () => {
        vi.mocked(claimExpiredUpload).mockResolvedValue({ verified: false });
        bucket.delete.mockRejectedValue(new Error('R2 is down'));

        await clearAbandonedUploads(db, r2);

        expect(audits()).toMatchObject([
            { result: 'failure', details: { reason: 'r2_error' } },
        ]);
    });
});

describe('cleanUpReleases', () => {
    it("purges the projects' catalog tags and the removed CDN URLs once", async () => {
        vi.mocked(listDueReleases).mockResolvedValue([
            dueRelease({
                builds: [buildRow({ cdn_path: PACK_PATH, published_at: 'x' })],
            }),
        ]);
        vi.mocked(purgeReleaseRow).mockResolvedValue(true);
        objects = new Set([`downloads/${PACK_PATH}`]);
        const env = {
            ASSETS_BUCKET: r2,
            ASSETS_ORIGIN: 'https://assets.sedaia-designs.org',
        } as unknown as Env;

        await cleanUpReleases(db, env);

        expect(purgeCache).toHaveBeenCalledExactlyOnceWith(env, {
            tags: ['catalog-releases-sakura-character-rig'],
            keys: [`downloads/${PACK_PATH}`],
        });
    });

    it('purges nothing when nothing public went', async () => {
        await cleanUpReleases(db, { ASSETS_BUCKET: r2 } as unknown as Env);
        expect(purgeCache).not.toHaveBeenCalled();
    });
});
