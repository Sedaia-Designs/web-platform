// Specs for deleting and restoring under /v2/admin/releases: grace periods, delete now, build
// deletion and its last-published-build rule.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '~/app';
import { SESSION_COOKIE_NAME } from '~/v2/admin/constants.ts';
import { useAdminDatabase } from '../lib/client.ts';
import {
    consumeDanger,
    getSession,
    touchSession,
    transaction,
    writeAudit,
    type AuditEntry,
    type SessionRow,
} from '../lib/sql.ts';
import { newSessionToken } from '../lib/tokens.ts';
import {
    deleteDraftBuild,
    getBuild,
    getRelease,
    lockRelease,
    purgeReleaseRow,
    restoreBuild,
    restoreRelease,
    scheduleBuildDeletion,
    scheduleReleaseDeletion,
    type LockedRelease,
} from './sql.ts';
import {
    isProjectManager,
    managedProjectIds,
    projectIdBySlug,
    releaseProjectId,
} from './managers/sql.ts';
import type { ReleaseBuild, ReleaseResponse } from './types.ts';

vi.mock('../lib/client.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/client.ts')>()),
    useAdminDatabase: vi.fn(),
}));
vi.mock('../lib/sql.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/sql.ts')>()),
    consumeDanger: vi.fn(),
    getSession: vi.fn(),
    touchSession: vi.fn(),
    transaction: vi.fn(),
    writeAudit: vi.fn(),
}));
vi.mock('./managers/sql.ts', () => ({
    isProjectManager: vi.fn(),
    managedProjectIds: vi.fn(),
    projectIdBySlug: vi.fn(),
    releaseProjectId: vi.fn(),
}));
vi.mock('./sql.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./sql.ts')>()),
    deleteDraftBuild: vi.fn(),
    getBuild: vi.fn(),
    getRelease: vi.fn(),
    lockRelease: vi.fn(),
    purgeReleaseRow: vi.fn(),
    restoreBuild: vi.fn(),
    restoreRelease: vi.fn(),
    scheduleBuildDeletion: vi.fn(),
    scheduleReleaseDeletion: vi.fn(),
}));

// region Fixtures
const db = { fake: 'client' };
const COOKIE = `__Host-${SESSION_COOKIE_NAME}`;
const ORIGIN = 'http://localhost:3004';
const USER_ID = '11111111-1111-1111-1111-111111111111';
const PROJECT_ID = '22222222-2222-2222-2222-222222222222';
const RELEASE_ID = '33333333-3333-4333-8333-333333333333';
const PACK_ID = '44444444-4444-4444-8444-444444444444';
const LITE_ID = '55555555-5555-4555-8555-555555555555';
const UPDATED_AT = '2026-12-12T10:00:00.123456+00:00';
const PACK_PATH =
    'blender/sakura-character-rig/release/R7/7.4.1/SACR.R7.4.1_Pack.blend';

let objects: Set<string>;
const bucket = { list: vi.fn(), delete: vi.fn() };
let env: Record<string, unknown>;
let token: string;

beforeEach(async () => {
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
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
    env = { ASSETS_BUCKET: bucket };
    vi.mocked(useAdminDatabase).mockResolvedValue(db as never);
    vi.mocked(transaction).mockImplementation((_db, work) => work());
    // Everyone manages the project unless a spec says otherwise
    vi.mocked(isProjectManager).mockResolvedValue(true);
    vi.mocked(managedProjectIds).mockResolvedValue([PROJECT_ID]);
    vi.mocked(projectIdBySlug).mockResolvedValue(PROJECT_ID);
    vi.mocked(releaseProjectId).mockResolvedValue(PROJECT_ID);
    vi.mocked(getSession).mockImplementation(async () => session());
    vi.mocked(touchSession).mockResolvedValue(
        new Date(Date.now() + 15 * 60_000),
    );
    ({ token } = await newSessionToken());
});

afterEach(() => {
    vi.restoreAllMocks();
});

function session(): SessionRow {
    return {
        user_id: USER_ID,
        username: 'sakura',
        display_name: 'Sakura',
        role: 'user',
        avatar_key: null,
        revoked: false,
        stage: 'authenticated',
        expired: false,
        idle: false,
        disabled: false,
        absolute_expires_at: new Date(Date.now() + 4 * 60 * 60_000),
        idle_expires_at: new Date(Date.now() + 15 * 60_000),
        elevated_until: null,
        elevated: false,
    };
}

function build(overrides: Partial<ReleaseBuild> = {}): ReleaseBuild {
    return {
        id: PACK_ID,
        buildKey: 'Pack',
        label: 'Pack',
        fileName: 'SACR.R7.4.1_Pack.blend',
        sizeBytes: 100,
        uploaded: true,
        published: false,
        deleteAfter: null,
        notes: null,
        sha256: 'a'.repeat(64),
        contentType: 'application/x-blender',
        uploadedAt: UPDATED_AT,
        cdnPath: null,
        publishedAt: null,
        updatedAt: UPDATED_AT,
        ...overrides,
    };
}

const published = (overrides: Partial<ReleaseBuild> = {}) =>
    build({
        published: true,
        cdnPath: PACK_PATH,
        publishedAt: UPDATED_AT,
        ...overrides,
    });

const lite = (overrides: Partial<ReleaseBuild> = {}) =>
    build({
        id: LITE_ID,
        buildKey: 'Lite',
        fileName: 'SACR.R7.4.1_Lite.blend',
        ...overrides,
    });

function release(overrides: Partial<ReleaseResponse> = {}): ReleaseResponse {
    return {
        id: RELEASE_ID,
        projectSlug: 'sakura-character-rig',
        branchKey: 'release',
        version: '7.4.1',
        displayVersion: 'R7.4.1',
        major: 'R7',
        state: 'draft',
        publishDate: null,
        undated: false,
        hidden: false,
        labels: [],
        listingVersions: [],
        builds: [build()],
        createdByApiKey: null,
        updatedAt: UPDATED_AT,
        deleteAfter: null,
        productName: null,
        requiresVersion: null,
        requiresVersionBasis: null,
        license: null,
        changelog: '',
        notes: '',
        gitTag: 'v7.4.1',
        createdAt: UPDATED_AT,
        ...overrides,
    };
}

function locked(
    overrides: Partial<ReleaseResponse> = {},
    current = true,
): LockedRelease {
    return {
        release: release(overrides),
        projectId: PROJECT_ID,
        current,
        branches: [{ key: 'release', prefix: 'R', description: '' }],
        multiBuild: true,
        cdnPrefix: 'blender/sakura-character-rig/',
        versionFolders: true,
    };
}

function send(method: string, path: string, body?: unknown) {
    return createApp().request(
        `/v2/admin/releases${path}`,
        {
            method,
            headers: {
                Origin: ORIGIN,
                Cookie: `${COOKIE}=${token}`,
                'Content-Type': 'application/json',
            },
            body: body === undefined ? undefined : JSON.stringify(body),
        },
        env as unknown as Env,
    );
}

function audits(): AuditEntry[] {
    return vi.mocked(writeAudit).mock.calls.map(([, entry]) => entry);
}
// endregion

describe('DELETE /{id}', () => {
    const path = `/${RELEASE_ID}`;

    beforeEach(() => {
        vi.mocked(getRelease).mockResolvedValue(
            release({ state: 'deleting', deleteAfter: UPDATED_AT }),
        );
    });

    it('schedules a draft a day out', async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked());

        const res = await send('DELETE', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ state: 'deleting' });
        expect(lockRelease).toHaveBeenCalledWith(db, RELEASE_ID, UPDATED_AT);
        expect(scheduleReleaseDeletion).toHaveBeenCalledWith(
            db,
            RELEASE_ID,
            '1 day',
        );
        expect(bucket.delete).not.toHaveBeenCalled();
        expect(consumeDanger).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            {
                action: 'release.delete',
                result: 'success',
                details: { state: 'draft', grace: '1 day' },
            },
        ]);
    });

    it.each(['published', 'scheduled', 'hidden'] as const)(
        'schedules a %s release a week out',
        async (state) => {
            vi.mocked(lockRelease).mockResolvedValue(
                locked({ state, builds: [published()] }),
            );

            const res = await send('DELETE', path, { updatedAt: UPDATED_AT });

            expect(res.status).toBe(200);
            expect(scheduleReleaseDeletion).toHaveBeenCalledWith(
                db,
                RELEASE_ID,
                '7 days',
            );
        },
    );

    it('answers 409 stale_row for an out-of-date copy', async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked({}, false));

        const res = await send('DELETE', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(409);
        expect(await res.json()).toMatchObject({ code: 'stale_row' });
        expect(scheduleReleaseDeletion).not.toHaveBeenCalled();
    });

    describe('delete now', () => {
        const staged = `staging/releases/${LITE_ID}/SACR.R7.4.1_Lite.blend`;
        const cdn = `downloads/${PACK_PATH}`;

        beforeEach(() => {
            objects = new Set([staged, cdn, 'downloads/other/file.zip']);
            vi.mocked(lockRelease).mockResolvedValue(
                locked({
                    state: 'deleting',
                    deleteAfter: UPDATED_AT,
                    publishDate: '2026-12-01',
                    builds: [published(), lite()],
                }),
            );
            vi.mocked(purgeReleaseRow).mockResolvedValue(true);
        });

        it('removes the files and the row with the typed version and a confirmation', async () => {
            vi.mocked(consumeDanger).mockResolvedValue(true);

            const res = await send('DELETE', path, {
                updatedAt: UPDATED_AT,
                confirmVersion: ' R7.4.1 ',
            });

            expect(res.status).toBe(204);
            expect(scheduleReleaseDeletion).toHaveBeenCalledWith(
                db,
                RELEASE_ID,
                '0 seconds',
            );
            expect(objects).toEqual(new Set(['downloads/other/file.zip']));
            expect(purgeReleaseRow).toHaveBeenCalledWith(db, RELEASE_ID);
            expect(audits()).toMatchObject([
                {
                    action: 'release.delete',
                    result: 'success',
                    details: { immediate: true, objects: 2, purged: true },
                },
            ]);
        });

        it('answers 403 without a confirmation, removing nothing', async () => {
            vi.mocked(consumeDanger).mockResolvedValue(false);

            const res = await send('DELETE', path, {
                updatedAt: UPDATED_AT,
                confirmVersion: 'R7.4.1',
            });

            expect(res.status).toBe(403);
            expect(await res.json()).toEqual({
                error: 'Confirmation required',
            });
            expect(scheduleReleaseDeletion).not.toHaveBeenCalled();
            expect(objects.has(cdn)).toBe(true);
            expect(purgeReleaseRow).not.toHaveBeenCalled();
            expect(audits()).toMatchObject([
                {
                    result: 'denied',
                    details: { reason: 'confirmation_required' },
                },
            ]);
        });

        it.each([undefined, '7.4.1', 'B7.4.1'])(
            'answers 400 for the typed version %j, keeping the confirmation',
            async (confirmVersion) => {
                const res = await send('DELETE', path, {
                    updatedAt: UPDATED_AT,
                    confirmVersion,
                });

                expect(res.status).toBe(400);
                expect(consumeDanger).not.toHaveBeenCalled();
                expect(objects.has(cdn)).toBe(true);
            },
        );

        it('leaves the due row for the cron trigger when R2 fails', async () => {
            vi.mocked(consumeDanger).mockResolvedValue(true);
            bucket.delete.mockRejectedValue(new Error('R2 is down'));

            const res = await send('DELETE', path, {
                updatedAt: UPDATED_AT,
                confirmVersion: 'R7.4.1',
            });

            expect(res.status).toBe(502);
            expect(await res.json()).toMatchObject({ code: 'r2_error' });
            expect(scheduleReleaseDeletion).toHaveBeenCalledWith(
                db,
                RELEASE_ID,
                '0 seconds',
            );
            expect(purgeReleaseRow).not.toHaveBeenCalled();
        });
    });
});

describe('POST /{id}/restore', () => {
    const path = `/${RELEASE_ID}/restore`;

    it('clears the deletion', async () => {
        vi.mocked(lockRelease).mockResolvedValue(
            locked({ state: 'deleting', deleteAfter: UPDATED_AT }),
        );
        vi.mocked(restoreRelease).mockResolvedValue(true);
        vi.mocked(getRelease).mockResolvedValue(release());

        const res = await send('POST', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ state: 'draft' });
        expect(restoreRelease).toHaveBeenCalledWith(db, RELEASE_ID);
        expect(audits()).toMatchObject([
            { action: 'release.restore', result: 'success' },
        ]);
    });

    it('answers 409 once the deletion time has come', async () => {
        vi.mocked(lockRelease).mockResolvedValue(
            locked({ state: 'deleting', deleteAfter: UPDATED_AT }),
        );
        vi.mocked(restoreRelease).mockResolvedValue(false);

        const res = await send('POST', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(409);
        expect(audits()).toMatchObject([
            { result: 'failure', details: { reason: 'due' } },
        ]);
    });

    it('answers 409 for a release not scheduled for deletion', async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked());

        const res = await send('POST', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(409);
        expect(restoreRelease).not.toHaveBeenCalled();
    });
});

describe('DELETE /{id}/builds/{buildId}', () => {
    const path = `/${RELEASE_ID}/builds/${LITE_ID}`;

    beforeEach(() => {
        vi.mocked(getRelease).mockResolvedValue(release());
    });

    it('deletes a draft build at once, with its staged files', async () => {
        objects = new Set([
            `staging/releases/${LITE_ID}/SACR.R7.4.1_Lite.blend`,
            `staging/releases/${LITE_ID}/old-name.blend`,
            `staging/releases/${PACK_ID}/SACR.R7.4.1_Pack.blend`,
        ]);
        vi.mocked(lockRelease).mockResolvedValue(
            locked({ builds: [build(), lite()] }),
        );
        vi.mocked(getBuild).mockResolvedValue({ build: lite(), current: true });
        vi.mocked(deleteDraftBuild).mockResolvedValue(true);

        const res = await send('DELETE', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(200);
        expect(deleteDraftBuild).toHaveBeenCalledWith(db, LITE_ID);
        expect(scheduleBuildDeletion).not.toHaveBeenCalled();
        expect(objects).toEqual(
            new Set([`staging/releases/${PACK_ID}/SACR.R7.4.1_Pack.blend`]),
        );
        expect(audits()).toMatchObject([
            {
                action: 'release_build.delete',
                result: 'success',
                details: { immediate: true, buildKey: 'Lite' },
            },
        ]);
    });

    it('schedules a published build a week out', async () => {
        const live = {
            state: 'published' as const,
            builds: [
                published(),
                lite({ published: true, cdnPath: 'x/R7/7.4.1/l.blend' }),
            ],
        };
        vi.mocked(lockRelease).mockResolvedValue(locked(live));
        vi.mocked(getBuild).mockResolvedValue({
            build: live.builds[1]!,
            current: true,
        });

        const res = await send('DELETE', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(200);
        expect(scheduleBuildDeletion).toHaveBeenCalledWith(
            db,
            LITE_ID,
            '7 days',
        );
        expect(deleteDraftBuild).not.toHaveBeenCalled();
        expect(bucket.delete).not.toHaveBeenCalled();
    });

    it("refuses a release's last published build", async () => {
        const live = {
            state: 'published' as const,
            builds: [
                published({ deleteAfter: UPDATED_AT }),
                lite({ published: true, cdnPath: 'x/R7/7.4.1/l.blend' }),
                build({ id: '66666666-6666-4666-8666-666666666666' }),
            ],
        };
        vi.mocked(lockRelease).mockResolvedValue(locked(live));
        vi.mocked(getBuild).mockResolvedValue({
            build: live.builds[1]!,
            current: true,
        });

        const res = await send('DELETE', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(409);
        expect(await res.json()).toMatchObject({
            message: expect.stringContaining('Delete the release instead'),
        });
        expect(scheduleBuildDeletion).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            { result: 'failure', details: { reason: 'last_published' } },
        ]);
    });

    it('refuses a build already scheduled for deletion', async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked());
        vi.mocked(getBuild).mockResolvedValue({
            build: lite({ deleteAfter: UPDATED_AT }),
            current: true,
        });

        const res = await send('DELETE', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(409);
        expect(deleteDraftBuild).not.toHaveBeenCalled();
    });

    it('refuses while the release is scheduled for deletion', async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked({ state: 'deleting' }));
        vi.mocked(getBuild).mockResolvedValue({ build: lite(), current: true });

        const res = await send('DELETE', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(409);
        expect(deleteDraftBuild).not.toHaveBeenCalled();
    });

    it('answers 409 stale_row for an out-of-date build', async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked());
        vi.mocked(getBuild).mockResolvedValue({
            build: lite(),
            current: false,
        });

        const res = await send('DELETE', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(409);
        expect(await res.json()).toMatchObject({ code: 'stale_row' });
    });
});

describe('POST /{id}/builds/{buildId}/restore', () => {
    const path = `/${RELEASE_ID}/builds/${LITE_ID}/restore`;

    beforeEach(() => {
        vi.mocked(lockRelease).mockResolvedValue(
            locked({ state: 'published' }),
        );
        vi.mocked(getRelease).mockResolvedValue(release());
    });

    it('restores a build scheduled for deletion', async () => {
        vi.mocked(getBuild).mockResolvedValue({
            build: lite({ published: true, deleteAfter: UPDATED_AT }),
            current: true,
        });
        vi.mocked(restoreBuild).mockResolvedValue(true);

        const res = await send('POST', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(200);
        expect(restoreBuild).toHaveBeenCalledWith(db, LITE_ID);
        expect(audits()).toMatchObject([
            { action: 'release_build.restore', result: 'success' },
        ]);
    });

    it('answers 409 once its time has come', async () => {
        vi.mocked(getBuild).mockResolvedValue({
            build: lite({ published: true, deleteAfter: UPDATED_AT }),
            current: true,
        });
        vi.mocked(restoreBuild).mockResolvedValue(false);

        const res = await send('POST', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(409);
    });

    it('answers 409 for a build not scheduled for deletion', async () => {
        vi.mocked(getBuild).mockResolvedValue({ build: lite(), current: true });

        const res = await send('POST', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(409);
        expect(restoreBuild).not.toHaveBeenCalled();
    });
});
