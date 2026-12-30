// Specs for the listing routes under /v2/admin/releases: reads, create, edit, order, Check now
// and delete, with the database, the platform sync and the cache purge mocked.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '~/app';
import { purgeCache } from '~/lib/cache-purge.ts';
import { SESSION_COOKIE_NAME } from '~/v2/admin/constants.ts';
import { useAdminDatabase } from '../../lib/client.ts';
import {
    getSession,
    touchSession,
    transaction,
    writeAudit,
    type AuditEntry,
    type SessionRow,
} from '../../lib/sql.ts';
import { newSessionToken } from '../../lib/tokens.ts';
import { getProject, lockProject } from '../sql.ts';
import type { ReleaseListingResponse, ReleaseProjectData } from '../types.ts';
import type { ListingSyncResult } from './fetch.ts';
import {
    deleteListing,
    getListing,
    insertListing,
    listListings,
    lockListing,
    orderListings,
    updateListing,
    writeSyncFailure,
    writeSyncSuccess,
    type SyncWrite,
} from './sql.ts';
import {
    isProjectManager,
    managedProjectIds,
    projectIdBySlug,
    releaseProjectId,
} from '../managers/sql.ts';
import { syncListings } from './sync.ts';

vi.mock('~/lib/cache-purge.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('~/lib/cache-purge.ts')>()),
    purgeCache: vi.fn(),
}));
vi.mock('../../lib/client.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../lib/client.ts')>()),
    useAdminDatabase: vi.fn(),
}));
vi.mock('../../lib/sql.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../lib/sql.ts')>()),
    getSession: vi.fn(),
    touchSession: vi.fn(),
    transaction: vi.fn(),
    writeAudit: vi.fn(),
}));
vi.mock('../sql.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../sql.ts')>()),
    getProject: vi.fn(),
    lockProject: vi.fn(),
}));
vi.mock('./sql.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./sql.ts')>()),
    deleteListing: vi.fn(),
    getListing: vi.fn(),
    insertListing: vi.fn(),
    listListings: vi.fn(),
    lockListing: vi.fn(),
    orderListings: vi.fn(),
    updateListing: vi.fn(),
    writeSyncFailure: vi.fn(),
    writeSyncSuccess: vi.fn(),
}));
vi.mock('../managers/sql.ts', () => ({
    isProjectManager: vi.fn(),
    managedProjectIds: vi.fn(),
    projectIdBySlug: vi.fn(),
    releaseProjectId: vi.fn(),
}));
vi.mock('./sync.ts', () => ({ syncListings: vi.fn() }));

// region Fixtures
const db = { fake: 'client' };
const COOKIE = `__Host-${SESSION_COOKIE_NAME}`;
const ORIGIN = 'http://localhost:3004';
const env = {} as Env;
const USER_ID = '11111111-1111-1111-1111-111111111111';
const PROJECT_ID = '22222222-2222-2222-2222-222222222222';
const LISTING_ID = '33333333-3333-4333-8333-333333333333';
const OTHER_ID = '44444444-4444-4444-8444-444444444444';
const UPDATED_AT = '2026-12-12T10:00:00.123456+00:00';
const UPDATED_AT_TEXT = '2026-12-12 10:00:00.123456+00';
const SLUG = 'blender-development';
const BASE = `/projects/${SLUG}/listings`;

let token: string;
let role: SessionRow['role'];

beforeEach(async () => {
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    role = 'sudoer';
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
    vi.mocked(purgeCache).mockResolvedValue({ status: 'purged' });
    vi.mocked(getProject).mockResolvedValue(project());
    vi.mocked(lockProject).mockResolvedValue({
        project: project(),
        current: true,
    });
    vi.mocked(listListings).mockResolvedValue([listing()]);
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
        avatar_key: null,
        role,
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

function project(): ReleaseProjectData {
    const branch = (key: string, prefix: string) => ({
        key,
        prefix,
        description: '',
        latest: null,
        drafts: 0,
        scheduled: 0,
    });
    return {
        id: PROJECT_ID,
        slug: SLUG,
        name: 'Blender Development',
        cdnPrefix: 'jetbrains/blender-development/',
        multiBuild: false,
        versionFolders: false,
        targetSoftware: null,
        repositoryUrl: null,
        gitTagFormat: 'v{version}',
        fileNameTemplate: null,
        changelogPresets: [],
        updatedAt: UPDATED_AT,
        published: false,
        branches: [branch('beta', 'B'), branch('canary', 'C')],
        listings: [],
    };
}

function listing(
    overrides: Partial<ReleaseListingResponse> = {},
): ReleaseListingResponse {
    return {
        id: LISTING_ID,
        platform: 'jetbrains-marketplace',
        fields: { pluginId: '33424', xmlId: 'dev.sedaia.blender' },
        identity: '33424',
        snapshot: { name: 'Blender Development' },
        pageUrl: 'https://plugins.jetbrains.com/plugin/33424',
        state: 'live',
        syncedAt: UPDATED_AT,
        syncError: null,
        hidden: false,
        perReleaseVersions: false,
        versionScheme: 'semver',
        displayOrder: 0,
        updatedAt: UPDATED_AT,
        ...overrides,
    };
}

const SYNCED: ListingSyncResult = {
    ok: true,
    snapshot: { name: 'Blender Development', xmlId: 'dev.sedaia.blender' },
    pageUrl: 'https://plugins.jetbrains.com/plugin/33424-blender-development',
    state: 'live',
};

function failed(
    reason: Extract<ListingSyncResult, { ok: false }>['reason'],
    message = 'platform said no',
): ListingSyncResult {
    return { ok: false, reason, message };
}

/** Makes the mocked sync answer `result` for the listing it is asked about. */
function syncAnswers(result: ListingSyncResult) {
    vi.mocked(syncListings).mockImplementation(
        async (listings) => new Map(listings.map((l) => [l.id, result])),
    );
}

function write(overrides: Partial<SyncWrite> = {}): SyncWrite {
    return {
        snapshotChanged: false,
        oldState: 'live',
        state: 'live',
        oldPageUrl: null,
        pageUrl: null,
        catalogChanged: false,
        ...overrides,
    };
}

function foundListing(overrides: Partial<ReleaseListingResponse> = {}) {
    return { listing: listing(overrides), updatedAt: UPDATED_AT_TEXT };
}

function lockedListing(
    overrides: Partial<ReleaseListingResponse> = {},
    current = true,
) {
    return { listing: listing(overrides), current };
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
        env,
    );
}

function audits(): AuditEntry[] {
    return vi.mocked(writeAudit).mock.calls.map(([, entry]) => entry);
}
// endregion

describe('GET /platforms', () => {
    it('lists the registry for the panel, to a plain user too', async () => {
        role = 'user';

        const res = await send('GET', '/platforms');

        expect(res.status).toBe(200);
        const platforms = (await res.json()) as { key: string; name: string }[];
        expect(platforms.map((p) => p.key)).toEqual([
            'jetbrains-marketplace',
            'blender-extensions',
        ]);
        expect(platforms[0]).toMatchObject({
            name: 'JetBrains Marketplace',
            domain: 'https://plugins.jetbrains.com/',
        });
        expect(platforms[0]).toHaveProperty('fieldSpecs.pluginId');
    });
});

describe('GET /projects/{slug}/listings', () => {
    it("answers the project's listings with the platform's name and domain", async () => {
        role = 'user';
        vi.mocked(listListings).mockResolvedValue([
            listing(),
            listing({ id: OTHER_ID, platform: 'gone-platform' }),
        ]);

        const res = await send('GET', BASE);

        expect(res.status).toBe(200);
        expect(listListings).toHaveBeenCalledWith(db, PROJECT_ID);
        expect(await res.json()).toEqual([
            {
                ...listing(),
                name: 'JetBrains Marketplace',
                domain: 'https://plugins.jetbrains.com/',
            },
            {
                ...listing({ id: OTHER_ID, platform: 'gone-platform' }),
                name: null,
                domain: null,
            },
        ]);
    });

    it('answers 404 for an unknown project', async () => {
        vi.mocked(getProject).mockResolvedValue(null);

        const res = await send('GET', BASE);

        expect(res.status).toBe(404);
    });
});

describe('writes need manage on the project', () => {
    it.each([
        ['POST', BASE, { platform: 'jetbrains-marketplace', fields: {} }],
        [
            'PATCH',
            `${BASE}/${LISTING_ID}`,
            { updatedAt: UPDATED_AT, hidden: true },
        ],
        ['PUT', `${BASE}/order`, { listingIds: [LISTING_ID] }],
        ['POST', `${BASE}/${LISTING_ID}/sync`, undefined],
        ['DELETE', `${BASE}/${LISTING_ID}`, undefined],
    ])('answers 403 to %s %s', async (method, path, body) => {
        role = 'user';
        vi.mocked(isProjectManager).mockResolvedValue(false);

        const res = await send(method, path, body);

        expect(res.status).toBe(403);
        expect(syncListings).not.toHaveBeenCalled();
        expect(insertListing).not.toHaveBeenCalled();
        expect(updateListing).not.toHaveBeenCalled();
        expect(orderListings).not.toHaveBeenCalled();
        expect(deleteListing).not.toHaveBeenCalled();
    });
});

describe('POST /projects/{slug}/listings', () => {
    const body = {
        platform: 'jetbrains-marketplace',
        fields: { pluginId: '33424', channels: { beta: 'dev' } },
    };

    beforeEach(() => {
        vi.mocked(insertListing).mockResolvedValue(LISTING_ID);
    });

    it('syncs, saves the snapshot and answers the listings with 201', async () => {
        syncAnswers(SYNCED);

        const res = await send('POST', BASE, body);

        expect(res.status).toBe(201);
        expect(syncListings).toHaveBeenCalledWith([
            {
                id: 'new',
                platform: 'jetbrains-marketplace',
                fields: { pluginId: '33424', channels: { beta: 'dev' } },
                branchKeys: ['beta', 'canary'],
            },
        ]);
        expect(lockProject).toHaveBeenCalledWith(db, SLUG, UPDATED_AT);
        expect(insertListing).toHaveBeenCalledWith(db, PROJECT_ID, {
            platform: 'jetbrains-marketplace',
            // The plugin's id is filled in from the snapshot
            fields: {
                pluginId: '33424',
                channels: { beta: 'dev' },
                xmlId: 'dev.sedaia.blender',
            },
            identity: '33424',
            snapshot: SYNCED.ok && SYNCED.snapshot,
            pageUrl: SYNCED.ok && SYNCED.pageUrl,
            state: 'live',
            syncError: null,
        });
        expect(audits()).toMatchObject([
            {
                action: 'release_listing.create',
                result: 'success',
                userId: USER_ID,
                details: {
                    id: LISTING_ID,
                    project: SLUG,
                    platform: 'jetbrains-marketplace',
                    identity: '33424',
                    state: 'live',
                },
            },
        ]);
        expect(purgeCache).toHaveBeenCalledExactlyOnceWith(env, {
            tags: ['catalog-releases-blender-development'],
            keys: [],
        });
    });

    it('keeps the xmlId the admin gave', async () => {
        syncAnswers(SYNCED);

        await send('POST', BASE, {
            ...body,
            fields: { pluginId: '33424', xmlId: 'dev.mine' },
        });

        expect(insertListing).toHaveBeenCalledWith(
            db,
            PROJECT_ID,
            expect.objectContaining({
                fields: { pluginId: '33424', xmlId: 'dev.mine' },
            }),
        );
    });

    it.each([
        ['not_found', 'listing_not_found'],
        ['unknown_channels', 'unknown_channels'],
        ['xml_id_mismatch', 'xml_id_mismatch'],
    ] as const)('refuses a %s sync with 422 %s', async (reason, code) => {
        syncAnswers(failed(reason, 'details here'));

        const res = await send('POST', BASE, body);

        expect(res.status).toBe(422);
        expect(await res.json()).toEqual({ code, message: 'details here' });
        expect(insertListing).not.toHaveBeenCalled();
        expect(purgeCache).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            {
                action: 'release_listing.create',
                result: 'failure',
                details: { reason: code, message: 'details here' },
            },
        ]);
    });

    it('saves with state error and no snapshot when the platform is down', async () => {
        syncAnswers(failed('network_error', 'x'.repeat(600)));

        const res = await send('POST', BASE, body);

        expect(res.status).toBe(201);
        expect(insertListing).toHaveBeenCalledWith(db, PROJECT_ID, {
            platform: 'jetbrains-marketplace',
            fields: body.fields,
            identity: '33424',
            snapshot: null,
            pageUrl: expect.stringMatching(
                /^https:\/\/plugins\.jetbrains\.com\/.*33424/,
            ),
            state: 'error',
            syncError: 'x'.repeat(500),
        });
        // An error listing is shown on the site
        expect(purgeCache).toHaveBeenCalledOnce();
    });

    it.each([
        ['a body that is not an object', 'nope'],
        ['no platform', { fields: {} }],
        ['fields that are not an object', { platform: 'x', fields: [] }],
    ])('answers 400 for %s', async (_name, bad) => {
        const res = await send('POST', BASE, bad);

        expect(res.status).toBe(400);
        expect(syncListings).not.toHaveBeenCalled();
    });

    it('answers 400 for an unknown platform without fetching', async () => {
        const res = await send('POST', BASE, {
            platform: 'modrinth',
            fields: {},
        });

        expect(res.status).toBe(400);
        expect(await res.json()).toMatchObject({ code: 'invalid_request' });
        expect(syncListings).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            { result: 'failure', details: { reason: 'unknown_platform' } },
        ]);
    });

    it('answers 400 for fields the registry refuses without fetching', async () => {
        const res = await send('POST', BASE, {
            platform: 'jetbrains-marketplace',
            fields: { pluginId: 'abc' },
        });

        expect(res.status).toBe(400);
        expect(await res.json()).toMatchObject({
            message: expect.stringContaining('pluginId'),
        });
        expect(syncListings).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            { details: { reason: 'invalid_fields' } },
        ]);
    });

    it('answers 400 naming branches the project does not have', async () => {
        const res = await send('POST', BASE, {
            platform: 'jetbrains-marketplace',
            fields: { pluginId: '33424', channels: { stable: '', rc: 'x' } },
        });

        expect(res.status).toBe(400);
        const { message } = (await res.json()) as { message: string };
        expect(message).toContain('"stable"');
        expect(message).toContain('"rc"');
        expect(syncListings).not.toHaveBeenCalled();
    });

    it('re-checks branches against the locked project', async () => {
        syncAnswers(SYNCED);
        vi.mocked(lockProject).mockResolvedValue({
            project: { ...project(), branches: [] },
            current: false,
        });

        const res = await send('POST', BASE, body);

        expect(res.status).toBe(400);
        expect(insertListing).not.toHaveBeenCalled();
    });

    it('answers 404 for an unknown project without fetching', async () => {
        vi.mocked(getProject).mockResolvedValue(null);

        const res = await send('POST', BASE, body);

        expect(res.status).toBe(404);
        expect(syncListings).not.toHaveBeenCalled();
    });

    it('answers 409 when the platform and identity are already listed', async () => {
        syncAnswers(SYNCED);
        vi.mocked(insertListing).mockRejectedValue(
            Object.assign(new Error('duplicate'), {
                code: '23505',
                constraint: 'release_listings_platform_identity_key',
            }),
        );

        const res = await send('POST', BASE, body);

        expect(res.status).toBe(409);
        expect(await res.json()).toEqual({
            code: 'conflict',
            message: 'This listing is already on a project.',
        });
        expect(purgeCache).not.toHaveBeenCalled();
    });

    it('saves a Blender listing', async () => {
        syncAnswers({
            ok: true,
            snapshot: { name: 'Sakura Rig' },
            pageUrl: 'https://extensions.blender.org/add-ons/sakura-rig/',
            state: 'pending',
        });

        const res = await send('POST', BASE, {
            platform: 'blender-extensions',
            fields: { extensionId: 'Sakura_Rig_GUI' },
        });

        expect(res.status).toBe(201);
        expect(insertListing).toHaveBeenCalledWith(
            db,
            PROJECT_ID,
            expect.objectContaining({
                platform: 'blender-extensions',
                fields: { extensionId: 'Sakura_Rig_GUI' },
                identity: 'Sakura_Rig_GUI',
                state: 'pending',
            }),
        );
    });
});

describe('PATCH /projects/{slug}/listings/{id}', () => {
    const path = `${BASE}/${LISTING_ID}`;

    beforeEach(() => {
        vi.mocked(getListing).mockResolvedValue(foundListing());
        vi.mocked(lockListing).mockResolvedValue(lockedListing());
    });

    it('syncs new fields and saves them with the snapshot', async () => {
        syncAnswers(SYNCED);

        const res = await send('PATCH', path, {
            updatedAt: UPDATED_AT,
            fields: { pluginId: '33424', channels: { canary: 'dev' } },
        });

        expect(res.status).toBe(200);
        expect(syncListings).toHaveBeenCalledOnce();
        expect(lockListing).toHaveBeenCalledWith(
            db,
            PROJECT_ID,
            LISTING_ID,
            UPDATED_AT,
        );
        expect(updateListing).toHaveBeenCalledWith(db, LISTING_ID, {
            save: {
                fields: {
                    pluginId: '33424',
                    channels: { canary: 'dev' },
                    xmlId: 'dev.sedaia.blender',
                },
                identity: '33424',
                snapshot: SYNCED.ok && SYNCED.snapshot,
                pageUrl: SYNCED.ok && SYNCED.pageUrl,
                state: 'live',
                syncError: null,
            },
        });
        expect(audits()).toMatchObject([
            {
                action: 'release_listing.update',
                result: 'success',
                details: {
                    id: LISTING_ID,
                    project: SLUG,
                    changed: { fields: expect.anything() },
                },
            },
        ]);
        expect(purgeCache).toHaveBeenCalledOnce();
    });

    it('fills xmlId from the snapshot on a success', async () => {
        vi.mocked(getListing).mockResolvedValue(
            foundListing({ fields: { pluginId: '33424' } }),
        );
        syncAnswers(SYNCED);

        await send('PATCH', path, {
            updatedAt: UPDATED_AT,
            fields: { pluginId: '33424', channels: { beta: '' } },
        });

        expect(updateListing).toHaveBeenCalledWith(db, LISTING_ID, {
            save: expect.objectContaining({
                fields: {
                    pluginId: '33424',
                    channels: { beta: '' },
                    xmlId: 'dev.sedaia.blender',
                },
                identity: '33424',
            }),
        });
    });

    it('saves state error with no snapshot when the platform is down', async () => {
        syncAnswers(failed('http_error', 'answered 503'));

        const res = await send('PATCH', path, {
            updatedAt: UPDATED_AT,
            fields: { pluginId: '99', xmlId: 'dev.sedaia.other' },
        });

        expect(res.status).toBe(200);
        expect(updateListing).toHaveBeenCalledWith(db, LISTING_ID, {
            save: expect.objectContaining({
                identity: '99',
                snapshot: null,
                state: 'error',
                syncError: 'answered 503',
                pageUrl: expect.stringContaining('99'),
            }),
        });
    });

    it('refuses a not_found sync with 422 and saves nothing', async () => {
        syncAnswers(failed('not_found'));

        const res = await send('PATCH', path, {
            updatedAt: UPDATED_AT,
            fields: { pluginId: '99' },
        });

        expect(res.status).toBe(422);
        expect(await res.json()).toMatchObject({ code: 'listing_not_found' });
        expect(updateListing).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            { result: 'failure', details: { reason: 'listing_not_found' } },
        ]);
    });

    it('changes hidden alone without fetching', async () => {
        const res = await send('PATCH', path, {
            updatedAt: UPDATED_AT,
            hidden: true,
        });

        expect(res.status).toBe(200);
        expect(syncListings).not.toHaveBeenCalled();
        expect(updateListing).toHaveBeenCalledWith(db, LISTING_ID, {
            hidden: true,
        });
        expect(audits()).toMatchObject([
            {
                result: 'success',
                details: { changed: { hidden: { old: false, new: true } } },
            },
        ]);
        // Hiding a shown listing changes the catalog
        expect(purgeCache).toHaveBeenCalledOnce();
    });

    it('switches per-release versions on without fetching, auditing and purging', async () => {
        const res = await send('PATCH', path, {
            updatedAt: UPDATED_AT,
            perReleaseVersions: true,
        });

        expect(res.status).toBe(200);
        expect(syncListings).not.toHaveBeenCalled();
        expect(updateListing).toHaveBeenCalledWith(db, LISTING_ID, {
            perReleaseVersions: true,
        });
        expect(audits()).toMatchObject([
            {
                result: 'success',
                details: {
                    changed: {
                        perReleaseVersions: { old: false, new: true },
                    },
                },
            },
        ]);
        // The catalog's listingVersions follow the switch
        expect(purgeCache).toHaveBeenCalledOnce();
    });

    it('does not purge for a switch change on a listing the catalog does not show', async () => {
        vi.mocked(lockListing).mockResolvedValue(
            lockedListing({ hidden: true }),
        );

        await send('PATCH', path, {
            updatedAt: UPDATED_AT,
            perReleaseVersions: true,
        });

        expect(updateListing).toHaveBeenCalledOnce();
        expect(purgeCache).not.toHaveBeenCalled();
    });

    it('changes the version scheme alone: audited, nothing fetched or purged', async () => {
        const res = await send('PATCH', path, {
            updatedAt: UPDATED_AT,
            versionScheme: 'free',
        });

        expect(res.status).toBe(200);
        expect(syncListings).not.toHaveBeenCalled();
        expect(updateListing).toHaveBeenCalledWith(db, LISTING_ID, {
            versionScheme: 'free',
        });
        expect(audits()).toMatchObject([
            {
                result: 'success',
                details: {
                    changed: { versionScheme: { old: 'semver', new: 'free' } },
                },
            },
        ]);
        expect(purgeCache).not.toHaveBeenCalled();
    });

    it('writes nothing when the switch and scheme already have the values sent', async () => {
        const res = await send('PATCH', path, {
            updatedAt: UPDATED_AT,
            perReleaseVersions: false,
            versionScheme: 'semver',
        });

        expect(res.status).toBe(200);
        expect(updateListing).not.toHaveBeenCalled();
        expect(purgeCache).not.toHaveBeenCalled();
    });

    it('does not fetch for fields equal to the stored ones', async () => {
        const res = await send('PATCH', path, {
            updatedAt: UPDATED_AT,
            fields: { xmlId: 'dev.sedaia.blender', pluginId: '33424' },
            hidden: true,
        });

        expect(res.status).toBe(200);
        expect(syncListings).not.toHaveBeenCalled();
        expect(updateListing).toHaveBeenCalledWith(db, LISTING_ID, {
            hidden: true,
        });
    });

    it('does not purge when a hidden listing stays hidden', async () => {
        vi.mocked(getListing).mockResolvedValue(foundListing({ hidden: true }));
        vi.mocked(lockListing).mockResolvedValue(
            lockedListing({ hidden: true }),
        );
        syncAnswers(SYNCED);

        const res = await send('PATCH', path, {
            updatedAt: UPDATED_AT,
            fields: { pluginId: '77' },
        });

        expect(res.status).toBe(200);
        expect(updateListing).toHaveBeenCalledOnce();
        expect(purgeCache).not.toHaveBeenCalled();
    });

    it('purges when unhiding a listing that has a state', async () => {
        vi.mocked(lockListing).mockResolvedValue(
            lockedListing({ hidden: true }),
        );

        await send('PATCH', path, { updatedAt: UPDATED_AT, hidden: false });

        expect(purgeCache).toHaveBeenCalledOnce();
    });

    it('does not purge a listing that never synced and stays unshown', async () => {
        vi.mocked(lockListing).mockResolvedValue(
            lockedListing({ state: null, snapshot: null }),
        );

        await send('PATCH', path, { updatedAt: UPDATED_AT, hidden: true });

        expect(updateListing).toHaveBeenCalledOnce();
        expect(purgeCache).not.toHaveBeenCalled();
    });

    it('writes nothing when nothing changes', async () => {
        const res = await send('PATCH', path, {
            updatedAt: UPDATED_AT,
            hidden: false,
        });

        expect(res.status).toBe(200);
        expect(updateListing).not.toHaveBeenCalled();
        expect(purgeCache).not.toHaveBeenCalled();
    });

    it('answers 409 stale_row for a copy that is plainly old, before fetching', async () => {
        const res = await send('PATCH', path, {
            updatedAt: '2026-12-11T10:00:00.000000+00:00',
            fields: { pluginId: '99' },
        });

        expect(res.status).toBe(409);
        expect(await res.json()).toMatchObject({ code: 'stale_row' });
        expect(syncListings).not.toHaveBeenCalled();
        expect(updateListing).not.toHaveBeenCalled();
    });

    it('answers 409 stale_row when the locked row changed meanwhile', async () => {
        syncAnswers(SYNCED);
        vi.mocked(lockListing).mockResolvedValue(lockedListing({}, false));

        const res = await send('PATCH', path, {
            updatedAt: UPDATED_AT,
            fields: { pluginId: '99' },
        });

        expect(res.status).toBe(409);
        expect(await res.json()).toMatchObject({ code: 'stale_row' });
        expect(updateListing).not.toHaveBeenCalled();
        expect(purgeCache).not.toHaveBeenCalled();
    });

    it('answers 409 when the new identity is already listed', async () => {
        syncAnswers(SYNCED);
        vi.mocked(updateListing).mockRejectedValue(
            Object.assign(new Error('duplicate'), {
                code: '23505',
                constraint: 'release_listings_platform_identity_key',
            }),
        );

        const res = await send('PATCH', path, {
            updatedAt: UPDATED_AT,
            fields: { pluginId: '99' },
        });

        expect(res.status).toBe(409);
        expect(await res.json()).toMatchObject({ code: 'conflict' });
    });

    it.each([
        ['nothing to change', { updatedAt: UPDATED_AT }],
        ['a missing updatedAt', { hidden: true }],
        [
            'an unknown version scheme',
            { updatedAt: UPDATED_AT, versionScheme: 'calver' },
        ],
        [
            'a non-boolean switch',
            { updatedAt: UPDATED_AT, perReleaseVersions: 'yes' },
        ],
    ])('answers 400 for %s', async (_name, bad) => {
        const res = await send('PATCH', path, bad);

        expect(res.status).toBe(400);
        expect(updateListing).not.toHaveBeenCalled();
    });

    it('ignores a platform in the body: it cannot change', async () => {
        const res = await send('PATCH', path, {
            updatedAt: UPDATED_AT,
            platform: 'blender-extensions',
            hidden: true,
        });

        expect(res.status).toBe(200);
        expect(updateListing).toHaveBeenCalledWith(db, LISTING_ID, {
            hidden: true,
        });
    });

    it('answers 400 for invalid fields or unknown branches without fetching', async () => {
        const invalid = await send('PATCH', path, {
            updatedAt: UPDATED_AT,
            fields: { pluginId: 'abc' },
        });
        const unknown = await send('PATCH', path, {
            updatedAt: UPDATED_AT,
            fields: { pluginId: '33424', channels: { stable: '' } },
        });

        expect(invalid.status).toBe(400);
        expect(unknown.status).toBe(400);
        expect(syncListings).not.toHaveBeenCalled();
    });

    it('answers 404 for an unknown listing or id', async () => {
        vi.mocked(getListing).mockResolvedValue(null);

        const missing = await send('PATCH', path, {
            updatedAt: UPDATED_AT,
            hidden: true,
        });
        const badId = await send('PATCH', `${BASE}/nope`, {
            updatedAt: UPDATED_AT,
            hidden: true,
        });

        expect(missing.status).toBe(404);
        expect(badId.status).toBe(404);
    });
});

describe('PUT /projects/{slug}/listings/order', () => {
    const two = [
        listing(),
        listing({ id: OTHER_ID, identity: '1', displayOrder: 1 }),
    ];

    beforeEach(() => {
        vi.mocked(listListings).mockResolvedValue(two);
    });

    it('puts the listings in the order sent and purges', async () => {
        vi.mocked(orderListings).mockResolvedValue(true);

        const res = await send('PUT', `${BASE}/order`, {
            listingIds: [OTHER_ID, LISTING_ID],
        });

        expect(res.status).toBe(200);
        expect(orderListings).toHaveBeenCalledWith(db, PROJECT_ID, [
            OTHER_ID,
            LISTING_ID,
        ]);
        expect(audits()).toMatchObject([
            {
                action: 'release_listing.update',
                result: 'success',
                details: {
                    project: SLUG,
                    order: [OTHER_ID, LISTING_ID],
                    moved: true,
                },
            },
        ]);
        expect(purgeCache).toHaveBeenCalledOnce();
    });

    it('does not purge when nothing moved or nothing is shown', async () => {
        vi.mocked(orderListings).mockResolvedValue(false);
        await send('PUT', `${BASE}/order`, {
            listingIds: [LISTING_ID, OTHER_ID],
        });

        vi.mocked(orderListings).mockResolvedValue(true);
        vi.mocked(listListings).mockResolvedValue(
            two.map((l) => ({ ...l, hidden: true })),
        );
        await send('PUT', `${BASE}/order`, {
            listingIds: [OTHER_ID, LISTING_ID],
        });

        expect(purgeCache).not.toHaveBeenCalled();
    });

    it("answers 409 stale_row when the ids aren't the project's listings", async () => {
        const res = await send('PUT', `${BASE}/order`, {
            listingIds: [LISTING_ID],
        });

        expect(res.status).toBe(409);
        expect(await res.json()).toMatchObject({ code: 'stale_row' });
        expect(orderListings).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            { result: 'failure', details: { reason: 'stale_row' } },
        ]);
    });

    it('refuses a listing twice or an empty list', async () => {
        const twice = await send('PUT', `${BASE}/order`, {
            listingIds: [LISTING_ID, LISTING_ID],
        });
        const empty = await send('PUT', `${BASE}/order`, { listingIds: [] });

        expect(twice.status).toBe(400);
        expect(empty.status).toBe(400);
    });
});

describe('POST /projects/{slug}/listings/{id}/sync', () => {
    const path = `${BASE}/${LISTING_ID}/sync`;

    beforeEach(() => {
        vi.mocked(getListing).mockResolvedValue(foundListing());
    });

    it('writes a success with the row version read and audits it', async () => {
        syncAnswers(SYNCED);
        vi.mocked(writeSyncSuccess).mockResolvedValue(
            write({ snapshotChanged: true, catalogChanged: true }),
        );

        const res = await send('POST', path);

        expect(res.status).toBe(200);
        expect(writeSyncSuccess).toHaveBeenCalledWith(
            db,
            { id: LISTING_ID, updatedAt: UPDATED_AT_TEXT },
            SYNCED,
        );
        expect(audits()).toMatchObject([
            {
                action: 'release_listing.sync',
                result: 'success',
                userId: USER_ID,
                details: {
                    id: LISTING_ID,
                    project: SLUG,
                    platform: 'jetbrains-marketplace',
                    identity: '33424',
                    changed: true,
                    state: 'live',
                },
            },
        ]);
        expect(purgeCache).toHaveBeenCalledOnce();
    });

    it('does not purge when the catalog is unchanged', async () => {
        syncAnswers(SYNCED);
        vi.mocked(writeSyncSuccess).mockResolvedValue(write());

        await send('POST', path);

        expect(purgeCache).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            { result: 'success', details: { changed: false } },
        ]);
    });

    it('records a not_found failure as missing and answers 200', async () => {
        syncAnswers(failed('not_found', 'gone'));
        vi.mocked(writeSyncFailure).mockResolvedValue(
            write({ state: 'missing', catalogChanged: true }),
        );

        const res = await send('POST', path);

        expect(res.status).toBe(200);
        expect(writeSyncFailure).toHaveBeenCalledWith(
            db,
            { id: LISTING_ID, updatedAt: UPDATED_AT_TEXT },
            {
                message: 'gone',
                state: 'missing',
                pageUrl: expect.stringContaining('33424'),
            },
        );
        expect(audits()).toMatchObject([
            {
                action: 'release_listing.sync',
                result: 'failure',
                details: { reason: 'not_found', message: 'gone' },
            },
        ]);
        expect(purgeCache).toHaveBeenCalledOnce();
    });

    it('records any other failure as error and answers 200', async () => {
        syncAnswers(failed('network_error', 'timeout'));
        vi.mocked(writeSyncFailure).mockResolvedValue(
            write({ state: 'error' }),
        );

        const res = await send('POST', path);

        expect(res.status).toBe(200);
        expect(writeSyncFailure).toHaveBeenCalledWith(
            db,
            expect.anything(),
            expect.objectContaining({ state: 'error', message: 'timeout' }),
        );
        expect(purgeCache).not.toHaveBeenCalled();
    });

    it('answers 200 and purges nothing when the listing was edited meanwhile', async () => {
        syncAnswers(SYNCED);
        vi.mocked(writeSyncSuccess).mockResolvedValue(null);

        const res = await send('POST', path);

        expect(res.status).toBe(200);
        expect(purgeCache).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            {
                result: 'success',
                details: { changed: false, superseded: true },
            },
        ]);
    });

    it('answers 404 for an unknown listing', async () => {
        vi.mocked(getListing).mockResolvedValue(null);

        const res = await send('POST', path);

        expect(res.status).toBe(404);
        expect(syncListings).not.toHaveBeenCalled();
    });
});

describe('DELETE /projects/{slug}/listings/{id}', () => {
    const path = `${BASE}/${LISTING_ID}`;

    beforeEach(() => {
        vi.mocked(getListing).mockResolvedValue(foundListing());
    });

    it('removes the listing, audits it and purges a shown one', async () => {
        vi.mocked(deleteListing).mockResolvedValue(true);

        const res = await send('DELETE', path);

        expect(res.status).toBe(200);
        expect(deleteListing).toHaveBeenCalledWith(db, PROJECT_ID, LISTING_ID);
        expect(audits()).toMatchObject([
            {
                action: 'release_listing.delete',
                result: 'success',
                details: {
                    id: LISTING_ID,
                    project: SLUG,
                    platform: 'jetbrains-marketplace',
                    identity: '33424',
                },
            },
        ]);
        expect(purgeCache).toHaveBeenCalledOnce();
    });

    it('does not purge a listing the catalog did not show', async () => {
        vi.mocked(deleteListing).mockResolvedValue(false);

        const res = await send('DELETE', path);

        expect(res.status).toBe(200);
        expect(purgeCache).not.toHaveBeenCalled();
    });

    it('answers 404 for an unknown listing without an audit', async () => {
        vi.mocked(deleteListing).mockResolvedValue(null);

        const res = await send('DELETE', path);

        expect(res.status).toBe(404);
        expect(audits()).toEqual([]);
    });
});
