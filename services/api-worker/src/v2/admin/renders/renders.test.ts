// Specs for GET and POST /v2/admin/renders, GET /renders/tags and /renders/{id}, PATCH and DELETE
// /renders/{id}, POST /renders/{id}/restore, PUT, PATCH and GET /renders/{id}/image, PUT and GET
// /renders/{id}/image/{variant}, GET /renders/{id}/files, and POST, PATCH and DELETE
// /renders/{id}/publish.
import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '~/app';
import {
    RENDER_DELETE_GRACE,
    SESSION_COOKIE_NAME,
} from '~/v2/admin/constants.ts';
import { useAdminDatabase } from '../lib/client.ts';
import {
    consumeDanger,
    getSession,
    touchSession,
    writeAudit,
    type SessionRow,
} from '../lib/sql.ts';
import { newSessionToken } from '../lib/tokens.ts';
import { slugify } from './index.ts';
import {
    basePathTaken,
    createRender,
    currentDate,
    deleteRender,
    getRender,
    inSavepoint,
    inTransaction,
    listRenders,
    listRenderTags,
    lockBasePath,
    lockRender,
    markVariantsUpdated,
    publishRender,
    purgeRender,
    replaceRenderImage,
    reschedulePublish,
    restoreRender,
    updateRender,
} from './sql.ts';

vi.mock('../lib/client.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/client.ts')>()),
    useAdminDatabase: vi.fn(),
}));
vi.mock('../lib/sql.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/sql.ts')>()),
    consumeDanger: vi.fn(),
    getSession: vi.fn(),
    touchSession: vi.fn(),
    writeAudit: vi.fn(),
}));
vi.mock('./sql.ts', () => ({
    basePathTaken: vi.fn(),
    createRender: vi.fn(),
    currentDate: vi.fn(),
    publishRender: vi.fn(),
    purgeRender: vi.fn(),
    replaceRenderImage: vi.fn(),
    reschedulePublish: vi.fn(),
    deleteRender: vi.fn(),
    getRender: vi.fn(),
    inSavepoint: vi.fn(),
    inTransaction: vi.fn(),
    listRenders: vi.fn(),
    lockBasePath: vi.fn(),
    lockRender: vi.fn(),
    listRenderTags: vi.fn(),
    markVariantsUpdated: vi.fn(),
    restoreRender: vi.fn(),
    updateRender: vi.fn(),
}));

const db = { fake: 'client' };
const COOKIE = `__Host-${SESSION_COOKIE_NAME}`;
const ORIGIN = 'http://localhost:3004';
const env = {} as Env;
const RENDER_ID = '59ff6ab1-f97e-4f25-a894-4c7f0e6713d8';

let token: string;

beforeEach(async () => {
    vi.resetAllMocks();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.mocked(useAdminDatabase).mockResolvedValue(db as never);
    vi.mocked(inTransaction).mockImplementation((_db, work) => work());
    vi.mocked(inSavepoint).mockImplementation((_db, work) => work());
    vi.mocked(lockRender).mockResolvedValue(true);
    vi.mocked(getSession).mockResolvedValue(session());
    vi.mocked(touchSession).mockResolvedValue(
        new Date(Date.now() + 15 * 60_000),
    );
    ({ token } = await newSessionToken());
});

/** A live stage 2 session, a sudoer's unless `role` says otherwise. */
function session(role: SessionRow['role'] = 'sudoer'): SessionRow {
    return {
        user_id: '11111111-1111-1111-1111-111111111111',
        username: 'sakura',
        display_name: 'Sakura',
        role,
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

function render(): RenderResponse {
    return {
        id: RENDER_ID,
        slug: 'sherese-camping-with-friends',
        displayName: 'Sherese Camping with Friends',
        publishDate: '2026-10-06',
        basePath: '/2026/renders/sherese-camping-with-friends/',
        originalImage: 'sherese-camping-with-friends-watermarked.png',
        description: 'A campfire in the Taiga',
        imageWidth: 3840,
        imageHeight: 2160,
        imageAlt: null,
        tags: ['camping', 'taiga'],
        uploadTimestamp: '2026-10-06T23:08:00+00:00',
        updatedAt: '2026-11-27T23:29:08+00:00',
        variantsUpdatedAt: null,
        hidden: false,
        mature: false,
        deleteAfter: null,
    };
}

/** {@link render} after it was deleted: scheduled for removal in a week. */
function scheduled(): RenderResponse {
    return { ...render(), deleteAfter: '2026-12-05T19:00:00+00:00' };
}

function get(path: string, { signedIn = true } = {}) {
    const headers: Record<string, string> = { Origin: ORIGIN };
    if (signedIn) headers.Cookie = `${COOKIE}=${token}`;
    return createApp().request(`/v2/admin/renders${path}`, { headers }, env);
}

describe('GET /v2/admin/renders', () => {
    it('lists every render', async () => {
        vi.mocked(listRenders).mockResolvedValue([render()]);

        const res = await get('');

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual([render()]);
        expect(listRenders).toHaveBeenCalledWith(db);
    });

    it('needs a session', async () => {
        const res = await get('', { signedIn: false });

        expect(res.status).toBe(401);
        expect(listRenders).not.toHaveBeenCalled();
    });
});

describe('a user account', () => {
    beforeEach(() => {
        vi.mocked(getSession).mockResolvedValue(session('user'));
    });

    it('can list and read renders', async () => {
        vi.mocked(listRenders).mockResolvedValue([render()]);
        vi.mocked(getRender).mockResolvedValue(render());

        expect((await get('')).status).toBe(200);
        expect((await get(`/${RENDER_ID}`)).status).toBe(200);
    });

    it.each([
        ['POST', ''],
        ['PATCH', `/${RENDER_ID}`],
        ['DELETE', `/${RENDER_ID}`],
        ['POST', `/${RENDER_ID}/restore`],
        ['PUT', `/${RENDER_ID}/image`],
        ['PUT', `/${RENDER_ID}/image/preview`],
        ['PATCH', `/${RENDER_ID}/image`],
        ['POST', `/${RENDER_ID}/publish`],
        ['PATCH', `/${RENDER_ID}/publish`],
        ['DELETE', `/${RENDER_ID}/publish`],
    ])('is refused %s %s with 403, changing nothing', async (method, path) => {
        const res = await createApp().request(
            `/v2/admin/renders${path}`,
            {
                method,
                headers: {
                    Origin: ORIGIN,
                    Cookie: `${COOKIE}=${token}`,
                    'Content-Type': 'application/json',
                },
                body: '{}',
            },
            env,
        );

        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: 'Forbidden' });
        for (const write of [
            createRender,
            updateRender,
            deleteRender,
            restoreRender,
            replaceRenderImage,
            publishRender,
            reschedulePublish,
            lockRender,
            consumeDanger,
        ]) {
            expect(write).not.toHaveBeenCalled();
        }
        expect(writeAudit).not.toHaveBeenCalled();
    });
});

describe('GET /v2/admin/renders/tags', () => {
    it('lists the tags instead of looking up a render named "tags"', async () => {
        vi.mocked(listRenderTags).mockResolvedValue(['camping', 'taiga']);

        const res = await get('/tags');

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual(['camping', 'taiga']);
        expect(getRender).not.toHaveBeenCalled();
    });

    it('needs a session', async () => {
        const res = await get('/tags', { signedIn: false });

        expect(res.status).toBe(401);
        expect(listRenderTags).not.toHaveBeenCalled();
    });
});

describe('GET /v2/admin/renders/{id}', () => {
    it('answers the render', async () => {
        vi.mocked(getRender).mockResolvedValue(render());

        const res = await get(`/${RENDER_ID}`);

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual(render());
        expect(getRender).toHaveBeenCalledWith(db, RENDER_ID);
    });

    it('answers 404 for an unknown id', async () => {
        vi.mocked(getRender).mockResolvedValue(null);

        const res = await get(`/${RENDER_ID}`);

        expect(res.status).toBe(404);
    });

    it('answers 404 without querying for an id that is not a UUID', async () => {
        const res = await get('/not-a-uuid');

        expect(res.status).toBe(404);
        expect(getRender).not.toHaveBeenCalled();
    });
});

describe('PATCH /v2/admin/renders/{id}', () => {
    function edit() {
        return {
            updatedAt: render().updatedAt,
            displayName: 'Sherese Camping',
            description: 'A campfire in the Taiga',
            imageAlt: 'Sherese by a campfire',
            tags: ['camping', 'taiga'],
            hidden: false,
            mature: true,
        };
    }

    function patch(id: string, body: unknown, { signedIn = true } = {}) {
        const headers: Record<string, string> = {
            Origin: ORIGIN,
            'Content-Type': 'application/json',
        };
        if (signedIn) headers.Cookie = `${COOKIE}=${token}`;
        return createApp().request(
            `/v2/admin/renders/${id}`,
            { method: 'PATCH', headers, body: JSON.stringify(body) },
            env,
        );
    }

    function lastAudit() {
        return vi.mocked(writeAudit).mock.calls.at(-1)?.[1];
    }

    it('saves the edit and answers the saved render', async () => {
        const saved = { ...render(), displayName: 'Sherese Camping' };
        vi.mocked(updateRender).mockResolvedValue({
            status: 'updated',
            render: saved,
        });

        const res = await patch(RENDER_ID, edit());

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual(saved);
        const { updatedAt, ...fields } = edit();
        expect(updateRender).toHaveBeenCalledWith(
            db,
            RENDER_ID,
            updatedAt,
            fields,
        );
        expect(lastAudit()).toMatchObject({
            action: 'render.update',
            result: 'success',
            details: { id: RENDER_ID },
        });
    });

    it('audits an unexpected database error before answering 500', async () => {
        vi.mocked(updateRender).mockRejectedValue(new Error('Neon is down'));

        const res = await patch(RENDER_ID, edit());

        expect(res.status).toBe(500);
        expect(lastAudit()).toMatchObject({
            action: 'render.update',
            result: 'failure',
            details: {
                reason: 'internal',
                id: RENDER_ID,
                message: 'Neon is down',
            },
        });
    });

    it('still answers 500 when the internal audit fails too', async () => {
        vi.mocked(updateRender).mockRejectedValue(new Error('Neon is down'));
        vi.mocked(writeAudit).mockRejectedValue(new Error('Neon is down'));

        const res = await patch(RENDER_ID, edit());

        expect(res.status).toBe(500);
    });

    it('trims the text, lowercases and dedupes tags, and stores an empty alt as null', async () => {
        vi.mocked(updateRender).mockResolvedValue({
            status: 'updated',
            render: render(),
        });

        await patch(RENDER_ID, {
            ...edit(),
            displayName: '  Sherese Camping ',
            imageAlt: '   ',
            tags: ['Camping', 'camping', ' taiga '],
        });

        expect(vi.mocked(updateRender).mock.calls[0]?.[3]).toMatchObject({
            displayName: 'Sherese Camping',
            imageAlt: null,
            tags: ['camping', 'taiga'],
        });
    });

    it('answers 409 when the render is scheduled for deletion', async () => {
        vi.mocked(updateRender).mockResolvedValue({ status: 'deleted' });

        const res = await patch(RENDER_ID, edit());

        expect(res.status).toBe(409);
        expect(await res.json()).toEqual({
            error: 'This render is scheduled for deletion. Restore it before changing it.',
        });
        expect(lastAudit()).toMatchObject({
            result: 'failure',
            details: { reason: 'deleted', id: RENDER_ID },
        });
    });

    it('answers 409 when the render changed since it was loaded', async () => {
        vi.mocked(updateRender).mockResolvedValue({ status: 'conflict' });

        const res = await patch(RENDER_ID, edit());

        expect(res.status).toBe(409);
        expect(lastAudit()).toMatchObject({
            result: 'failure',
            details: { reason: 'conflict', id: RENDER_ID },
        });
    });

    it('answers 404 for an unknown id', async () => {
        vi.mocked(updateRender).mockResolvedValue({ status: 'missing' });

        const res = await patch(RENDER_ID, edit());

        expect(res.status).toBe(404);
    });

    it('answers 404 without saving for an id that is not a UUID', async () => {
        const res = await patch('not-a-uuid', edit());

        expect(res.status).toBe(404);
        expect(updateRender).not.toHaveBeenCalled();
    });

    it('answers 400 without saving for a blank name', async () => {
        const res = await patch(RENDER_ID, { ...edit(), displayName: '  ' });

        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({
            error: expect.stringContaining('displayName'),
        });
        expect(updateRender).not.toHaveBeenCalled();
        expect(lastAudit()).toMatchObject({
            result: 'failure',
            details: { reason: 'invalid_request' },
        });
    });

    it('answers 400 without saving when the row version is missing', async () => {
        const { updatedAt: _, ...rest } = edit();

        const res = await patch(RENDER_ID, rest);

        expect(res.status).toBe(400);
        expect(updateRender).not.toHaveBeenCalled();
    });

    it('needs a session', async () => {
        const res = await patch(RENDER_ID, edit(), { signedIn: false });

        expect(res.status).toBe(401);
        expect(updateRender).not.toHaveBeenCalled();
    });
});

describe('DELETE /v2/admin/renders/{id}', () => {
    const SLUG = render().slug;
    const bucket = {
        list: vi.fn(),
        delete: vi.fn(),
    };
    const bucketEnv = { ASSETS_BUCKET: bucket } as unknown as Env;

    function del(id: string, body: unknown, { signedIn = true } = {}) {
        const headers: Record<string, string> = {
            Origin: ORIGIN,
            'Content-Type': 'application/json',
        };
        if (signedIn) headers.Cookie = `${COOKIE}=${token}`;
        return createApp().request(
            `/v2/admin/renders/${id}`,
            { method: 'DELETE', headers, body: JSON.stringify(body) },
            bucketEnv,
        );
    }

    function lastAudit() {
        return vi.mocked(writeAudit).mock.calls.at(-1)?.[1];
    }

    beforeEach(() => {
        vi.mocked(consumeDanger).mockResolvedValue(true);
    });

    it('schedules the render for deletion and answers it', async () => {
        vi.mocked(deleteRender).mockResolvedValue({
            status: 'deleted',
            render: scheduled(),
        });

        const res = await del(RENDER_ID, { slug: SLUG });

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual(scheduled());
        expect(deleteRender).toHaveBeenCalledWith(
            db,
            RENDER_ID,
            SLUG,
            RENDER_DELETE_GRACE,
        );
        expect(lastAudit()).toMatchObject({
            action: 'render.delete',
            result: 'success',
            details: {
                id: RENDER_ID,
                slug: SLUG,
                deleteAfter: scheduled().deleteAfter,
            },
        });
    });

    it('waits a day for an unpublished render and a week for a published one', () => {
        expect(RENDER_DELETE_GRACE).toEqual({
            unpublishedGrace: '1 day',
            publishedGrace: '7 days',
        });
    });

    it('trims the typed slug', async () => {
        vi.mocked(deleteRender).mockResolvedValue({
            status: 'deleted',
            render: scheduled(),
        });

        await del(RENDER_ID, { slug: `  ${SLUG} ` });

        expect(deleteRender).toHaveBeenCalledWith(
            db,
            RENDER_ID,
            SLUG,
            RENDER_DELETE_GRACE,
        );
    });

    describe('of a render already scheduled for deletion', () => {
        const CDN_FOLDER = `creations${render().basePath}`;
        const STAGING_FOLDER = `staging/renders/${RENDER_ID}/`;

        beforeEach(() => {
            vi.mocked(deleteRender).mockResolvedValue({
                status: 'due',
                render: scheduled(),
            });
            bucket.list.mockImplementation(
                async ({ prefix }: { prefix: string }) => ({
                    objects:
                        prefix === CDN_FOLDER
                            ? [
                                  { key: `${CDN_FOLDER}preview.webp` },
                                  { key: `${CDN_FOLDER}thumbnail.webp` },
                              ]
                            : [],
                    truncated: false,
                }),
            );
            vi.mocked(purgeRender).mockResolvedValue(true);
        });

        it('removes its files and row at once and answers 204', async () => {
            const res = await del(RENDER_ID, { slug: SLUG });

            expect(res.status).toBe(204);
            expect(bucket.list).toHaveBeenCalledWith({
                prefix: STAGING_FOLDER,
                cursor: undefined,
            });
            expect(bucket.delete).toHaveBeenCalledWith([
                `${CDN_FOLDER}preview.webp`,
                `${CDN_FOLDER}thumbnail.webp`,
            ]);
            expect(purgeRender).toHaveBeenCalledWith(db, RENDER_ID);
            expect(lastAudit()).toMatchObject({
                action: 'render.delete',
                result: 'success',
                details: {
                    id: RENDER_ID,
                    slug: SLUG,
                    immediate: true,
                    objects: 2,
                    purged: true,
                },
            });
        });

        it('keeps the row for the cron trigger and answers 502 when R2 fails', async () => {
            bucket.list.mockRejectedValue(new Error('R2 is down'));

            const res = await del(RENDER_ID, { slug: SLUG });

            expect(res.status).toBe(502);
            expect(purgeRender).not.toHaveBeenCalled();
            expect(lastAudit()).toMatchObject({
                result: 'failure',
                details: {
                    reason: 'r2_error',
                    id: RENDER_ID,
                    immediate: true,
                },
            });
        });
    });

    it('answers 403 without deleting when there is no password confirmation', async () => {
        vi.mocked(consumeDanger).mockResolvedValue(false);

        const res = await del(RENDER_ID, { slug: SLUG });

        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: 'Confirmation required' });
        expect(deleteRender).not.toHaveBeenCalled();
    });

    it('answers 400 when the slug does not match', async () => {
        vi.mocked(deleteRender).mockResolvedValue({ status: 'mismatch' });

        const res = await del(RENDER_ID, { slug: 'another-render' });

        expect(res.status).toBe(400);
        expect(lastAudit()).toMatchObject({
            action: 'render.delete',
            result: 'failure',
            details: { reason: 'slug_mismatch', id: RENDER_ID },
        });
    });

    it('answers 400 without deleting when the slug is missing or blank', async () => {
        expect((await del(RENDER_ID, {})).status).toBe(400);
        expect((await del(RENDER_ID, { slug: '   ' })).status).toBe(400);
        expect(deleteRender).not.toHaveBeenCalled();
        expect(lastAudit()).toMatchObject({
            result: 'failure',
            details: { reason: 'invalid_request' },
        });
    });

    it('answers 404 for an unknown id', async () => {
        vi.mocked(deleteRender).mockResolvedValue({ status: 'missing' });

        const res = await del(RENDER_ID, { slug: SLUG });

        expect(res.status).toBe(404);
    });

    it('answers 404 without deleting for an id that is not a UUID', async () => {
        const res = await del('not-a-uuid', { slug: SLUG });

        expect(res.status).toBe(404);
        expect(deleteRender).not.toHaveBeenCalled();
    });

    it('needs a session', async () => {
        const res = await del(RENDER_ID, { slug: SLUG }, { signedIn: false });

        expect(res.status).toBe(401);
        expect(deleteRender).not.toHaveBeenCalled();
    });
});

describe('POST /v2/admin/renders/{id}/restore', () => {
    function restore(id: string, { signedIn = true } = {}) {
        const headers: Record<string, string> = { Origin: ORIGIN };
        if (signedIn) headers.Cookie = `${COOKIE}=${token}`;
        return createApp().request(
            `/v2/admin/renders/${id}/restore`,
            { method: 'POST', headers },
            env,
        );
    }

    it('cancels the deletion and answers the render', async () => {
        vi.mocked(restoreRender).mockResolvedValue({
            status: 'restored',
            render: render(),
        });

        const res = await restore(RENDER_ID);

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual(render());
        expect(restoreRender).toHaveBeenCalledWith(db, RENDER_ID);
        expect(lastAudit()).toMatchObject({
            action: 'render.restore',
            result: 'success',
            details: { id: RENDER_ID },
        });
    });

    it('answers 409 for a render that is not scheduled for deletion', async () => {
        vi.mocked(restoreRender).mockResolvedValue({ status: 'not_deleted' });

        const res = await restore(RENDER_ID);

        expect(res.status).toBe(409);
        expect(lastAudit()).toMatchObject({
            result: 'failure',
            details: { reason: 'not_deleted' },
        });
    });

    it('answers 409 once its time has passed', async () => {
        vi.mocked(restoreRender).mockResolvedValue({ status: 'expired' });

        const res = await restore(RENDER_ID);

        expect(res.status).toBe(409);
        expect(lastAudit()).toMatchObject({
            result: 'failure',
            details: { reason: 'expired' },
        });
    });

    it('answers 404 for an unknown id', async () => {
        vi.mocked(restoreRender).mockResolvedValue({ status: 'missing' });

        expect((await restore(RENDER_ID)).status).toBe(404);
    });

    it('answers 404 without querying for an id that is not a UUID', async () => {
        expect((await restore('not-a-uuid')).status).toBe(404);
        expect(restoreRender).not.toHaveBeenCalled();
    });

    it('needs a session', async () => {
        const res = await restore(RENDER_ID, { signedIn: false });

        expect(res.status).toBe(401);
        expect(restoreRender).not.toHaveBeenCalled();
    });
});

function lastAudit() {
    return vi.mocked(writeAudit).mock.calls.at(-1)?.[1];
}

/** {@link render} before it is published: no publish date or folder, and a `.png` image. */
function unpublished(): RenderResponse {
    return {
        ...render(),
        slug: 'sherese-camping',
        originalImage: 'sherese-camping.png',
        publishDate: null,
        basePath: null,
    };
}

const STAGED_KEY = `staging/renders/${RENDER_ID}/sherese-camping.png`;

function concat(...parts: (number[] | Uint8Array | string)[]): Uint8Array {
    return new Uint8Array(
        Buffer.concat(
            parts.map((part) =>
                typeof part === 'string'
                    ? Buffer.from(part)
                    : Buffer.from(part),
            ),
        ),
    );
}

const be32 = (n: number) => [
    n >>> 24,
    (n >> 16) & 0xff,
    (n >> 8) & 0xff,
    n & 0xff,
];

/**
 * The start of a PNG of the given size, up to its pixels: enough for its header to be read. With
 * an orientation, an `eXIf` chunk carries it.
 */
function pngFile(width: number, height: number, orientation?: number) {
    const ihdr = concat(
        be32(13),
        'IHDR',
        be32(width),
        be32(height),
        [8, 2, 0, 0, 0],
        be32(0),
    );
    const exif =
        orientation === undefined
            ? concat()
            : (() => {
                  const tiff = concat(
                      'MM',
                      [0, 42],
                      be32(8),
                      [0, 1],
                      [0x01, 0x12],
                      [0, 3],
                      be32(1),
                      [0, orientation, 0, 0],
                      be32(0),
                  );
                  return concat(be32(tiff.length), 'eXIf', tiff, be32(0));
              })();
    const idat = concat(be32(4), 'IDAT', 'data', be32(0));
    return concat(
        [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
        ihdr,
        exif,
        idat,
    );
}

/** A lossless WebP header of the given size. */
function webpFile(width: number, height: number) {
    const bits = (width - 1) | ((height - 1) << 14);
    return concat(
        'RIFF',
        be32(0),
        'WEBP',
        'VP8L',
        be32(0),
        [0x2f],
        [bits & 0xff, (bits >> 8) & 0xff, (bits >> 16) & 0xff, bits >>> 24],
        new Uint8Array(8),
    );
}

/** The start of a JPEG of the given size, up to its frame header. */
function jpegFile(width: number, height: number) {
    return concat(
        [0xff, 0xd8, 0xff, 0xc0],
        [0, 17, 8],
        [height >> 8, height & 0xff, width >> 8, width & 0xff],
        new Uint8Array(10),
        [0xff, 0xda],
    );
}

/** {@link unpublished}'s image: a 3840 × 2160 PNG. */
const PNG_4K = pngFile(3840, 2160);

/** Everything a stream gives, joined. */
async function readAll(
    stream: ReadableStream<Uint8Array>,
): Promise<Uint8Array> {
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Workers' `FixedLengthStream`: passes the stream through, as the real one does at its length. */
function stubFixedLengthStream() {
    vi.stubGlobal(
        'FixedLengthStream',
        class extends TransformStream {
            constructor(_length: number) {
                super();
            }
        },
    );
}

describe('POST /v2/admin/renders', () => {
    function fields() {
        return {
            displayName: 'Sherese Camping',
            description: 'A campfire in the Taiga',
            imageAlt: '',
            tags: ['Camping', 'taiga'],
            hidden: false,
            mature: false,
            image: { contentType: 'image/png', width: 3840, height: 2160 },
        };
    }

    function post(body: unknown, { signedIn = true } = {}) {
        const headers: Record<string, string> = {
            Origin: ORIGIN,
            'Content-Type': 'application/json',
        };
        if (signedIn) headers.Cookie = `${COOKIE}=${token}`;
        return createApp().request(
            '/v2/admin/renders',
            { method: 'POST', headers, body: JSON.stringify(body) },
            env,
        );
    }

    it('adds the render, naming its slug and image after the display name', async () => {
        vi.mocked(createRender).mockResolvedValue(unpublished());

        const res = await post(fields());

        expect(res.status).toBe(201);
        expect(await res.json()).toEqual(unpublished());
        expect(createRender).toHaveBeenCalledWith(db, {
            slug: 'sherese-camping',
            displayName: 'Sherese Camping',
            description: 'A campfire in the Taiga',
            imageAlt: null,
            tags: ['camping', 'taiga'],
            hidden: false,
            mature: false,
            originalImage: 'sherese-camping.png',
            imageWidth: 3840,
            imageHeight: 2160,
        });
        expect(lastAudit()).toMatchObject({
            action: 'render.create',
            result: 'success',
            details: { id: RENDER_ID, slug: 'sherese-camping' },
        });
    });

    it('saves a JPEG as .jpg', async () => {
        vi.mocked(createRender).mockResolvedValue(unpublished());

        await post({
            ...fields(),
            image: { contentType: 'image/jpeg', width: 10, height: 10 },
        });

        expect(vi.mocked(createRender).mock.calls[0]?.[1]).toMatchObject({
            originalImage: 'sherese-camping.jpg',
        });
    });

    it('keeps a WebP named "preview" from taking the preview\'s file name', async () => {
        vi.mocked(createRender).mockResolvedValue(unpublished());

        await post({
            ...fields(),
            displayName: 'Preview',
            image: { contentType: 'image/webp', width: 10, height: 10 },
        });

        expect(vi.mocked(createRender).mock.calls[0]?.[1]).toMatchObject({
            slug: 'preview',
            originalImage: 'preview-render.webp',
        });
    });

    it('answers 400 for an image type renders cannot have', async () => {
        const res = await post({
            ...fields(),
            image: { contentType: 'image/svg+xml', width: 10, height: 10 },
        });

        expect(res.status).toBe(400);
        expect(createRender).not.toHaveBeenCalled();
        expect(lastAudit()).toMatchObject({
            action: 'render.create',
            result: 'failure',
            details: { reason: 'invalid_request' },
        });
    });

    it('answers 400 without a name', async () => {
        const res = await post({ ...fields(), displayName: '  ' });

        expect(res.status).toBe(400);
        expect(createRender).not.toHaveBeenCalled();
    });

    it('needs a session', async () => {
        const res = await post(fields(), { signedIn: false });

        expect(res.status).toBe(401);
        expect(createRender).not.toHaveBeenCalled();
    });
});

describe('slugify', () => {
    it('joins lowercase words with hyphens and drops accents', () => {
        expect(slugify("  Renée's Café — Night!  ")).toBe('renee-s-cafe-night');
    });

    it('falls back to "render" for a name without Latin letters or digits', () => {
        expect(slugify('夜桜')).toBe('render');
    });

    it('never ends in a hyphen after shortening', () => {
        const slug = slugify(`${'a'.repeat(79)} b`);
        expect(slug).toBe('a'.repeat(79));
    });
});

describe('/v2/admin/renders/{id}/image', () => {
    const bucket = {
        head: vi.fn(),
        put: vi.fn(),
        get: vi.fn(),
        delete: vi.fn(),
    };
    const bucketEnv = { ASSETS_BUCKET: bucket } as unknown as Env;

    beforeEach(stubFixedLengthStream);

    function put(
        body: string | Uint8Array,
        contentType = 'image/png',
        { signedIn = true } = {},
    ) {
        const headers: Record<string, string> = {
            Origin: ORIGIN,
            'Content-Type': contentType,
            'Content-Length': String(
                typeof body === 'string' ? body.length : body.byteLength,
            ),
        };
        if (signedIn) headers.Cookie = `${COOKIE}=${token}`;
        return createApp().request(
            `/v2/admin/renders/${RENDER_ID}/image`,
            { method: 'PUT', headers, body },
            bucketEnv,
        );
    }

    function getImage(headers: Record<string, string> = {}) {
        return createApp().request(
            `/v2/admin/renders/${RENDER_ID}/image`,
            {
                headers: {
                    Origin: ORIGIN,
                    Cookie: `${COOKIE}=${token}`,
                    ...headers,
                },
            },
            bucketEnv,
        );
    }

    describe('PUT', () => {
        it('streams the image into staging under the render id', async () => {
            vi.mocked(getRender).mockResolvedValue(unpublished());
            bucket.head.mockResolvedValue(null);

            const res = await put(PNG_4K);

            expect(res.status).toBe(204);
            expect(bucket.put).toHaveBeenCalledWith(
                STAGED_KEY,
                expect.any(ReadableStream),
                {
                    httpMetadata: { contentType: 'image/png' },
                    customMetadata: { renderId: RENDER_ID },
                },
            );
            // The bytes read for the header are stored too, not just the rest
            expect(await readAll(bucket.put.mock.calls[0]![1])).toEqual(PNG_4K);
            expect(markVariantsUpdated).not.toHaveBeenCalled();
            expect(lastAudit()).toMatchObject({
                action: 'render.image',
                result: 'success',
                details: { id: RENDER_ID, key: STAGED_KEY, first: true },
            });
        });

        it('audits an R2 failure and answers 502', async () => {
            vi.mocked(getRender).mockResolvedValue(unpublished());
            bucket.head.mockResolvedValue(null);
            bucket.put.mockRejectedValue(new Error('R2 is down'));

            const res = await put(PNG_4K);

            expect(res.status).toBe(502);
            expect(await res.json()).toEqual({
                error: "The image couldn't be stored. Try again.",
            });
            expect(lastAudit()).toMatchObject({
                action: 'render.image',
                result: 'failure',
                details: {
                    reason: 'r2_error',
                    id: RENDER_ID,
                    key: STAGED_KEY,
                    message: 'R2 is down',
                },
            });
        });

        it('answers 409 without uploading for a render scheduled for deletion', async () => {
            vi.mocked(getRender).mockResolvedValue({
                ...unpublished(),
                deleteAfter: '2026-11-29T19:00:00+00:00',
            });

            const res = await put(PNG_4K);

            expect(res.status).toBe(409);
            expect(bucket.put).not.toHaveBeenCalled();
            expect(lastAudit()).toMatchObject({
                result: 'failure',
                details: { reason: 'deleted', id: RENDER_ID },
            });
        });

        it('replaces an earlier upload', async () => {
            vi.mocked(getRender).mockResolvedValue(unpublished());
            bucket.head.mockResolvedValue({});

            const res = await put(PNG_4K);

            expect(res.status).toBe(204);
            expect(lastAudit()).toMatchObject({ details: { first: false } });
        });

        it('removes the staged image and answers 409 when the render was published during the upload', async () => {
            vi.mocked(getRender)
                .mockResolvedValueOnce(unpublished())
                .mockResolvedValueOnce({
                    ...unpublished(),
                    basePath: '/2026/renders/sherese-camping/',
                });
            bucket.head.mockResolvedValue(null);

            const res = await put(PNG_4K);

            expect(res.status).toBe(409);
            expect(bucket.put).toHaveBeenCalled();
            expect(bucket.delete).toHaveBeenCalledWith(STAGED_KEY);
            expect(lastAudit()).toMatchObject({
                result: 'failure',
                details: { reason: 'moved', id: RENDER_ID, key: STAGED_KEY },
            });
        });

        it('notes a stray image it could not remove', async () => {
            vi.mocked(getRender)
                .mockResolvedValueOnce(unpublished())
                .mockResolvedValueOnce(null);
            bucket.head.mockResolvedValue(null);
            bucket.delete.mockRejectedValue(new Error('R2 is down'));

            const res = await put(PNG_4K);

            expect(res.status).toBe(409);
            expect(lastAudit()).toMatchObject({
                details: { reason: 'moved', strayLeft: true },
            });
        });

        it('answers 415 for a type other than the one the image was named for', async () => {
            vi.mocked(getRender).mockResolvedValue(unpublished());

            const res = await put(jpegFile(3840, 2160), 'image/jpeg');

            expect(res.status).toBe(415);
            expect(bucket.put).not.toHaveBeenCalled();
        });

        it('answers 415 when the file is another format than it was sent as', async () => {
            vi.mocked(getRender).mockResolvedValue(unpublished());

            const res = await put(jpegFile(3840, 2160), 'image/png');

            expect(res.status).toBe(415);
            expect(await res.json()).toEqual({
                error: 'This image was sent as PNG, but the file is JPEG.',
            });
            expect(bucket.put).not.toHaveBeenCalled();
            expect(lastAudit()).toMatchObject({
                result: 'failure',
                details: {
                    reason: 'wrong_format',
                    contentType: 'image/png',
                    format: 'image/jpeg',
                },
            });
        });

        it('answers 415 for a file that is no image', async () => {
            vi.mocked(getRender).mockResolvedValue(unpublished());

            const res = await put('png bytes, honestly');

            expect(res.status).toBe(415);
            expect(bucket.put).not.toHaveBeenCalled();
            expect(lastAudit()).toMatchObject({
                details: { reason: 'wrong_format' },
            });
        });

        it('answers 422 when the file ends before its size can be read', async () => {
            vi.mocked(getRender).mockResolvedValue(unpublished());

            const res = await put(PNG_4K.subarray(0, 20));

            expect(res.status).toBe(422);
            expect(bucket.put).not.toHaveBeenCalled();
            expect(lastAudit()).toMatchObject({
                details: { reason: 'no_header' },
            });
        });

        it('answers 422 when the image is not the size the render was saved for', async () => {
            vi.mocked(getRender).mockResolvedValue(unpublished());

            const res = await put(pngFile(1920, 1080));

            expect(res.status).toBe(422);
            expect(await res.json()).toEqual({
                error: 'This image is 1920 × 1080, but the render was saved for 3840 × 2160. Choose the image again.',
            });
            expect(bucket.put).not.toHaveBeenCalled();
            expect(lastAudit()).toMatchObject({
                details: {
                    reason: 'wrong_size',
                    width: 1920,
                    height: 1080,
                    expected: { width: 3840, height: 2160 },
                },
            });
        });

        it('takes an image turned by its EXIF orientation at its upright size', async () => {
            vi.mocked(getRender).mockResolvedValue({
                ...unpublished(),
                imageWidth: 2160,
                imageHeight: 3840,
            });
            bucket.head.mockResolvedValue(null);

            const res = await put(pngFile(3840, 2160, 6));

            expect(res.status).toBe(204);
        });

        it('refuses a swapped size without an orientation that turns it', async () => {
            vi.mocked(getRender).mockResolvedValue({
                ...unpublished(),
                imageWidth: 2160,
                imageHeight: 3840,
            });

            const res = await put(pngFile(3840, 2160, 3));

            expect(res.status).toBe(422);
            expect(bucket.put).not.toHaveBeenCalled();
        });

        it('answers 409 once the render is published', async () => {
            vi.mocked(getRender).mockResolvedValue({
                ...render(),
                originalImage: 'sherese-camping.png',
            });

            const res = await put(PNG_4K);

            expect(res.status).toBe(409);
            expect(bucket.put).not.toHaveBeenCalled();
            expect(lastAudit()).toMatchObject({
                result: 'failure',
                details: { reason: 'published' },
            });
        });

        it('answers 404 for an unknown render', async () => {
            vi.mocked(getRender).mockResolvedValue(null);

            const res = await put(PNG_4K);

            expect(res.status).toBe(404);
            expect(bucket.put).not.toHaveBeenCalled();
        });

        it('needs a session', async () => {
            const res = await put(PNG_4K, 'image/png', {
                signedIn: false,
            });

            expect(res.status).toBe(401);
            expect(bucket.put).not.toHaveBeenCalled();
        });
    });

    describe('GET', () => {
        it('answers the staged image with its type and ETag', async () => {
            vi.mocked(getRender).mockResolvedValue(unpublished());
            bucket.get.mockResolvedValue({
                body: new Blob(['png bytes']).stream(),
                httpEtag: '"abc"',
                writeHttpMetadata: (headers: Headers) =>
                    headers.set('Content-Type', 'image/png'),
            });

            const res = await getImage();

            expect(res.status).toBe(200);
            expect(await res.text()).toBe('png bytes');
            expect(res.headers.get('Content-Type')).toBe('image/png');
            expect(res.headers.get('ETag')).toBe('"abc"');
            expect(bucket.get.mock.calls[0]?.[0]).toBe(STAGED_KEY);
        });

        it('answers 304 when the browser has the current copy', async () => {
            vi.mocked(getRender).mockResolvedValue(unpublished());
            bucket.get.mockResolvedValue({
                httpEtag: '"abc"',
                writeHttpMetadata: () => {},
            });

            const res = await getImage({ 'If-None-Match': '"abc"' });

            expect(res.status).toBe(304);
        });

        it('answers 404 before an image was uploaded', async () => {
            vi.mocked(getRender).mockResolvedValue(unpublished());
            bucket.get.mockResolvedValue(null);

            const res = await getImage();

            expect(res.status).toBe(404);
        });

        it('answers 404 once the render is published', async () => {
            vi.mocked(getRender).mockResolvedValue(render());

            const res = await getImage();

            expect(res.status).toBe(404);
            expect(bucket.get).not.toHaveBeenCalled();
        });
    });
});

describe('PATCH /v2/admin/renders/{id}/image', () => {
    const STAGING_FOLDER = `staging/renders/${RENDER_ID}/`;
    const bucket = { list: vi.fn(), delete: vi.fn() };
    const bucketEnv = { ASSETS_BUCKET: bucket } as unknown as Env;

    function change(
        image: unknown = {
            contentType: 'image/jpeg',
            width: 1920,
            height: 1080,
        },
        updatedAt = unpublished().updatedAt,
    ) {
        return createApp().request(
            `/v2/admin/renders/${RENDER_ID}/image`,
            {
                method: 'PATCH',
                headers: {
                    Origin: ORIGIN,
                    Cookie: `${COOKIE}=${token}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ updatedAt, image }),
            },
            bucketEnv,
        );
    }

    beforeEach(() => {
        bucket.list.mockResolvedValue({
            objects: [
                { key: STAGED_KEY },
                { key: `${STAGING_FOLDER}preview.webp` },
                { key: `${STAGING_FOLDER}thumbnail.webp` },
            ],
            truncated: false,
        });
    });

    it('clears staging, then renames and resizes the image for the new one', async () => {
        vi.mocked(getRender).mockResolvedValue(unpublished());
        const saved = {
            ...unpublished(),
            originalImage: 'sherese-camping.jpg',
            imageWidth: 1920,
            imageHeight: 1080,
        };
        vi.mocked(replaceRenderImage).mockResolvedValue({
            status: 'replaced',
            render: saved,
        });

        const res = await change();

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual(saved);
        expect(bucket.delete).toHaveBeenCalledWith([
            STAGED_KEY,
            `${STAGING_FOLDER}preview.webp`,
            `${STAGING_FOLDER}thumbnail.webp`,
        ]);
        expect(replaceRenderImage).toHaveBeenCalledWith(
            db,
            RENDER_ID,
            unpublished().updatedAt,
            {
                originalImage: 'sherese-camping.jpg',
                imageWidth: 1920,
                imageHeight: 1080,
            },
        );
        expect(bucket.delete.mock.invocationCallOrder[0]!).toBeLessThan(
            vi.mocked(replaceRenderImage).mock.invocationCallOrder[0]!,
        );
        expect(lastAudit()).toMatchObject({
            action: 'render.image',
            result: 'success',
            details: {
                id: RENDER_ID,
                replaced: true,
                originalImage: 'sherese-camping.jpg',
                removed: 3,
            },
        });
    });

    it('answers 409 without deleting anything when the render changed since it was loaded', async () => {
        vi.mocked(getRender).mockResolvedValue(unpublished());

        const res = await change(undefined, '2026-11-28T10:00:00+00:00');

        expect(res.status).toBe(409);
        expect(bucket.delete).not.toHaveBeenCalled();
        expect(replaceRenderImage).not.toHaveBeenCalled();
        expect(lastAudit()).toMatchObject({
            result: 'failure',
            details: { reason: 'conflict', replaced: true },
        });
    });

    it('answers 409 without deleting anything once the render is published', async () => {
        vi.mocked(getRender).mockResolvedValue(render());

        const res = await change(undefined, render().updatedAt);

        expect(res.status).toBe(409);
        expect(bucket.delete).not.toHaveBeenCalled();
        expect(lastAudit()).toMatchObject({
            details: { reason: 'published', replaced: true },
        });
    });

    it('answers 409 without deleting anything for a render scheduled for deletion', async () => {
        vi.mocked(getRender).mockResolvedValue({
            ...unpublished(),
            deleteAfter: '2026-11-29T19:00:00+00:00',
        });

        const res = await change();

        expect(res.status).toBe(409);
        expect(bucket.delete).not.toHaveBeenCalled();
    });

    it('answers 502 without changing the row when R2 fails', async () => {
        vi.mocked(getRender).mockResolvedValue(unpublished());
        bucket.list.mockRejectedValue(new Error('R2 is down'));

        const res = await change();

        expect(res.status).toBe(502);
        expect(replaceRenderImage).not.toHaveBeenCalled();
        expect(lastAudit()).toMatchObject({
            result: 'failure',
            details: { reason: 'r2_error', replaced: true },
        });
    });

    it('answers 400 for an image type renders cannot have', async () => {
        const res = await change({
            contentType: 'image/gif',
            width: 1920,
            height: 1080,
        });

        expect(res.status).toBe(400);
        expect(getRender).not.toHaveBeenCalled();
        expect(bucket.delete).not.toHaveBeenCalled();
    });

    it('answers 404 for an unknown render', async () => {
        vi.mocked(getRender).mockResolvedValue(null);

        const res = await change();

        expect(res.status).toBe(404);
        expect(bucket.delete).not.toHaveBeenCalled();
    });
});

describe('PUT /v2/admin/renders/{id}/image/{variant}', () => {
    const bucket = { head: vi.fn(), put: vi.fn(), delete: vi.fn() };
    const bucketEnv = { ASSETS_BUCKET: bucket } as unknown as Env;
    // unpublished()'s 3840 × 2160 image, fit within each variant's box
    const PREVIEW = webpFile(1920, 1080);
    const THUMBNAIL = webpFile(320, 180);

    beforeEach(stubFixedLengthStream);

    function put(
        variant: string,
        body: string | Uint8Array,
        {
            contentType = 'image/webp',
            length = String(
                typeof body === 'string' ? body.length : body.byteLength,
            ),
        } = {},
    ) {
        return createApp().request(
            `/v2/admin/renders/${RENDER_ID}/image/${variant}`,
            {
                method: 'PUT',
                headers: {
                    Origin: ORIGIN,
                    Cookie: `${COOKIE}=${token}`,
                    'Content-Type': contentType,
                    'Content-Length': length,
                },
                body,
            },
            bucketEnv,
        );
    }

    it.each(['preview', 'thumbnail'])(
        'stages the %s beside the image',
        async (variant) => {
            vi.mocked(getRender).mockResolvedValue(unpublished());
            bucket.head.mockResolvedValue(null);

            const file = variant === 'preview' ? PREVIEW : THUMBNAIL;
            const res = await put(variant, file);

            const key = `staging/renders/${RENDER_ID}/${variant}.webp`;
            expect(res.status).toBe(204);
            expect(bucket.put).toHaveBeenCalledWith(
                key,
                expect.any(ReadableStream),
                {
                    httpMetadata: { contentType: 'image/webp' },
                    customMetadata: { renderId: RENDER_ID },
                },
            );
            expect(markVariantsUpdated).toHaveBeenCalledWith(db, RENDER_ID);
            expect(lastAudit()).toMatchObject({
                action: 'render.image',
                result: 'success',
                details: { id: RENDER_ID, variant, key },
            });
        },
    );

    it('audits a database error after storing the variant and answers 500', async () => {
        vi.mocked(getRender).mockResolvedValue(unpublished());
        bucket.head.mockResolvedValue(null);
        vi.mocked(markVariantsUpdated).mockRejectedValue(
            new Error('Neon is down'),
        );

        const res = await put('preview', PREVIEW);

        expect(res.status).toBe(500);
        expect(bucket.put).toHaveBeenCalled();
        expect(lastAudit()).toMatchObject({
            result: 'failure',
            details: {
                reason: 'db_error',
                variant: 'preview',
                key: `staging/renders/${RENDER_ID}/preview.webp`,
                message: 'Neon is down',
            },
        });
    });

    it('answers 404 for another variant name', async () => {
        const res = await put('original', PREVIEW);

        expect(res.status).toBe(404);
        expect(getRender).not.toHaveBeenCalled();
    });

    it('answers 415 for a type other than WebP', async () => {
        vi.mocked(getRender).mockResolvedValue(unpublished());

        const res = await put('preview', PNG_4K, {
            contentType: 'image/png',
        });

        expect(res.status).toBe(415);
        expect(bucket.put).not.toHaveBeenCalled();
    });

    it('answers 413 past the variant limit', async () => {
        vi.mocked(getRender).mockResolvedValue(unpublished());

        const res = await put('preview', PREVIEW, {
            length: String(11 * 1024 * 1024),
        });

        expect(res.status).toBe(413);
        expect(bucket.put).not.toHaveBeenCalled();
    });

    it('answers 415 for a PNG file sent as WebP', async () => {
        vi.mocked(getRender).mockResolvedValue(unpublished());

        const res = await put('preview', pngFile(1920, 1080));

        expect(res.status).toBe(415);
        expect(bucket.put).not.toHaveBeenCalled();
        expect(lastAudit()).toMatchObject({
            details: { reason: 'wrong_format', variant: 'preview' },
        });
    });

    it("answers 422 for a variant that isn't the image fit within its box", async () => {
        vi.mocked(getRender).mockResolvedValue(unpublished());

        const res = await put('thumbnail', webpFile(320, 320));

        expect(res.status).toBe(422);
        expect(await res.json()).toEqual({
            error: "This thumbnail is 320 × 320, but this render's must be 320 × 180. Choose the image again to remake it.",
        });
        expect(bucket.put).not.toHaveBeenCalled();
        expect(markVariantsUpdated).not.toHaveBeenCalled();
        expect(lastAudit()).toMatchObject({
            details: {
                reason: 'wrong_size',
                variant: 'thumbnail',
                expected: { width: 320, height: 180 },
            },
        });
    });

    it('refuses a variant at its swapped size', async () => {
        vi.mocked(getRender).mockResolvedValue(unpublished());

        const res = await put('preview', webpFile(1080, 1920));

        expect(res.status).toBe(422);
    });

    it("stores a published render's variant in its CDN folder", async () => {
        vi.mocked(getRender).mockResolvedValue(render());
        bucket.head.mockResolvedValue(null);

        const res = await put('thumbnail', THUMBNAIL);

        const key =
            'creations/2026/renders/sherese-camping-with-friends/thumbnail.webp';
        expect(res.status).toBe(204);
        expect(bucket.put).toHaveBeenCalledWith(
            key,
            expect.any(ReadableStream),
            {
                httpMetadata: { contentType: 'image/webp' },
                customMetadata: { renderId: RENDER_ID },
            },
        );
        expect(markVariantsUpdated).toHaveBeenCalledWith(db, RENDER_ID);
        expect(lastAudit()).toMatchObject({
            result: 'success',
            details: { variant: 'thumbnail', key, published: true },
        });
    });

    it('removes a variant left in the old CDN folder of a render unscheduled during the upload', async () => {
        vi.mocked(getRender)
            .mockResolvedValueOnce(render())
            .mockResolvedValueOnce({
                ...render(),
                basePath: null,
                publishDate: null,
            });
        bucket.head.mockResolvedValue(null);

        const res = await put('thumbnail', THUMBNAIL);

        const key =
            'creations/2026/renders/sherese-camping-with-friends/thumbnail.webp';
        expect(res.status).toBe(409);
        expect(bucket.delete).toHaveBeenCalledWith(key);
        expect(markVariantsUpdated).not.toHaveBeenCalled();
        expect(lastAudit()).toMatchObject({
            result: 'failure',
            details: { reason: 'moved', variant: 'thumbnail', key },
        });
    });

    it('keeps a variant stored in a render deleted during the upload', async () => {
        vi.mocked(getRender)
            .mockResolvedValueOnce(unpublished())
            .mockResolvedValueOnce({
                ...unpublished(),
                deleteAfter: '2026-12-05T19:00:00+00:00',
            });
        bucket.head.mockResolvedValue(null);

        const res = await put('preview', PREVIEW);

        expect(res.status).toBe(204);
        expect(bucket.delete).not.toHaveBeenCalled();
    });

    it('answers 409 without storing for a render scheduled for deletion', async () => {
        vi.mocked(getRender).mockResolvedValue(scheduled());

        const res = await put('thumbnail', THUMBNAIL);

        expect(res.status).toBe(409);
        expect(bucket.put).not.toHaveBeenCalled();
    });
});

describe('GET /v2/admin/renders/{id}/files', () => {
    const bucket = { head: vi.fn(), get: vi.fn() };
    const bucketEnv = { ASSETS_BUCKET: bucket } as unknown as Env;
    const UPLOADED = new Date('2026-11-28T10:00:00Z');

    function getFiles(id = RENDER_ID) {
        return createApp().request(
            `/v2/admin/renders/${id}/files`,
            { headers: { Origin: ORIGIN, Cookie: `${COOKIE}=${token}` } },
            bucketEnv,
        );
    }

    /** R2 holding these files, each as the start of a file of its size. */
    function store(files: Record<string, Uint8Array>) {
        bucket.head.mockImplementation(async (key: string) => {
            const file = files[key];
            return file === undefined
                ? null
                : {
                      size: file.byteLength,
                      uploaded: UPLOADED,
                      httpMetadata: { contentType: 'image/webp' },
                  };
        });
        bucket.get.mockImplementation(async (key: string) => {
            const file = files[key];
            return file === undefined
                ? null
                : { arrayBuffer: async () => file.slice().buffer };
        });
    }

    it("describes an unpublished render's staged files, with a missing one as null", async () => {
        vi.mocked(getRender).mockResolvedValue(unpublished());
        const staging = `staging/renders/${RENDER_ID}/`;
        const preview = webpFile(1920, 1080);
        store({ [STAGED_KEY]: PNG_4K, [`${staging}preview.webp`]: preview });

        const res = await getFiles();

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            location: 'staging',
            image: {
                key: STAGED_KEY,
                stored: {
                    bytes: PNG_4K.byteLength,
                    contentType: 'image/webp',
                    uploaded: UPLOADED.toISOString(),
                    width: 3840,
                    height: 2160,
                },
            },
            preview: {
                key: `${staging}preview.webp`,
                stored: {
                    bytes: preview.byteLength,
                    contentType: 'image/webp',
                    uploaded: UPLOADED.toISOString(),
                    width: 1920,
                    height: 1080,
                },
            },
            thumbnail: { key: `${staging}thumbnail.webp`, stored: null },
        });
        expect(bucket.get).toHaveBeenCalledWith(STAGED_KEY, {
            range: { offset: 0, length: PNG_4K.byteLength },
        });
    });

    it("looks in a published render's CDN folder", async () => {
        vi.mocked(getRender).mockResolvedValue(render());
        store({});

        const res = await getFiles();

        const folder = 'creations/2026/renders/sherese-camping-with-friends/';
        expect(await res.json()).toMatchObject({
            location: 'cdn',
            image: {
                key: `${folder}sherese-camping-with-friends-watermarked.png`,
            },
            thumbnail: { key: `${folder}thumbnail.webp`, stored: null },
        });
    });

    it('gives no pixel size for a file whose header is unreadable', async () => {
        vi.mocked(getRender).mockResolvedValue(unpublished());
        store({
            [STAGED_KEY]: new TextEncoder().encode('not an image at all'),
        });

        const body = (await (await getFiles()).json()) as {
            image: { stored: { width: unknown; height: unknown } };
        };

        expect(body.image.stored).toMatchObject({ width: null, height: null });
    });

    it('answers 404 for an unknown render', async () => {
        vi.mocked(getRender).mockResolvedValue(null);

        expect((await getFiles()).status).toBe(404);
    });

    it('answers 404 without querying for an id that is not a UUID', async () => {
        expect((await getFiles('nope')).status).toBe(404);
        expect(getRender).not.toHaveBeenCalled();
    });
});

describe('GET /v2/admin/renders/{id}/image/{variant}', () => {
    const bucket = { get: vi.fn() };
    const bucketEnv = { ASSETS_BUCKET: bucket } as unknown as Env;

    function getVariant(variant: string) {
        return createApp().request(
            `/v2/admin/renders/${RENDER_ID}/image/${variant}`,
            { headers: { Origin: ORIGIN, Cookie: `${COOKIE}=${token}` } },
            bucketEnv,
        );
    }

    it('answers the staged thumbnail', async () => {
        vi.mocked(getRender).mockResolvedValue(unpublished());
        bucket.get.mockResolvedValue({
            body: new Blob(['webp bytes']).stream(),
            httpEtag: '"t"',
            writeHttpMetadata: (headers: Headers) =>
                headers.set('Content-Type', 'image/webp'),
        });

        const res = await getVariant('thumbnail');

        expect(res.status).toBe(200);
        expect(await res.text()).toBe('webp bytes');
        expect(res.headers.get('Content-Type')).toBe('image/webp');
        expect(bucket.get.mock.calls[0]?.[0]).toBe(
            `staging/renders/${RENDER_ID}/thumbnail.webp`,
        );
    });

    it('answers 404 for another variant name', async () => {
        const res = await getVariant('original');

        expect(res.status).toBe(404);
        expect(getRender).not.toHaveBeenCalled();
    });

    it('answers 404 once the render is published', async () => {
        vi.mocked(getRender).mockResolvedValue(render());

        const res = await getVariant('thumbnail');

        expect(res.status).toBe(404);
        expect(bucket.get).not.toHaveBeenCalled();
    });
});

describe('POST /v2/admin/renders/{id}/publish', () => {
    const bucket = {
        list: vi.fn(),
        get: vi.fn(),
        put: vi.fn(),
        delete: vi.fn(),
    };
    const bucketEnv = { ASSETS_BUCKET: bucket } as unknown as Env;
    const PREVIEW_KEY = `staging/renders/${RENDER_ID}/preview.webp`;
    const THUMBNAIL_KEY = `staging/renders/${RENDER_ID}/thumbnail.webp`;

    beforeEach(() => {
        stubFixedLengthStream();
        vi.mocked(getRender).mockResolvedValue(unpublished());
        vi.mocked(currentDate).mockResolvedValue('2026-11-28');
        vi.mocked(basePathTaken).mockResolvedValue(false);
        // The staged files, and an empty folder on the CDN
        bucket.list.mockImplementation(async ({ prefix }) => ({
            objects: prefix.startsWith('staging/')
                ? [
                      { key: STAGED_KEY },
                      { key: PREVIEW_KEY },
                      { key: THUMBNAIL_KEY },
                  ]
                : [],
            truncated: false,
        }));
        bucket.get.mockImplementation(async () => ({
            body: new Blob(['bytes']).stream(),
            size: 5,
            httpMetadata: { contentType: 'image/png' },
            customMetadata: {},
        }));
    });

    function publish(body: unknown, { signedIn = true } = {}) {
        const headers: Record<string, string> = {
            Origin: ORIGIN,
            'Content-Type': 'application/json',
        };
        if (signedIn) headers.Cookie = `${COOKIE}=${token}`;
        return createApp().request(
            `/v2/admin/renders/${RENDER_ID}/publish`,
            { method: 'POST', headers, body: JSON.stringify(body) },
            bucketEnv,
        );
    }

    function published(publishDate: string, slug = 'sherese-camping') {
        const basePath = `/${publishDate.slice(0, 4)}/renders/${slug}/`;
        return { ...unpublished(), slug, basePath, publishDate };
    }

    it('answers 409 without moving files for a render scheduled for deletion', async () => {
        vi.mocked(getRender).mockResolvedValue({
            ...unpublished(),
            deleteAfter: '2026-11-29T19:00:00+00:00',
        });

        const res = await publish({
            updatedAt: unpublished().updatedAt,
            publishDate: null,
        });

        expect(res.status).toBe(409);
        expect(bucket.put).not.toHaveBeenCalled();
        expect(publishRender).not.toHaveBeenCalled();
        expect(lastAudit()).toMatchObject({
            action: 'render.publish',
            result: 'failure',
            details: { reason: 'deleted', id: RENDER_ID },
        });
    });

    it("publishes today without a date, moving the staged files to the render's folder", async () => {
        vi.mocked(publishRender).mockResolvedValue({
            status: 'published',
            render: published('2026-11-28'),
        });

        const res = await publish({
            updatedAt: unpublished().updatedAt,
            publishDate: null,
        });

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual(published('2026-11-28'));
        expect(publishRender).toHaveBeenCalledWith(
            db,
            RENDER_ID,
            unpublished().updatedAt,
            {
                slug: 'sherese-camping',
                basePath: '/2026/renders/sherese-camping/',
                publishDate: '2026-11-28',
            },
        );
        expect(bucket.put.mock.calls.map((call) => call[0])).toEqual([
            'creations/2026/renders/sherese-camping/sherese-camping.png',
            'creations/2026/renders/sherese-camping/preview.webp',
            'creations/2026/renders/sherese-camping/thumbnail.webp',
        ]);
        expect(bucket.delete).toHaveBeenCalledWith([
            STAGED_KEY,
            PREVIEW_KEY,
            THUMBNAIL_KEY,
        ]);
        expect(lastAudit()).toMatchObject({
            action: 'render.publish',
            result: 'success',
            details: { id: RENDER_ID, scheduled: false },
        });
    });

    it('schedules a later date, under that year', async () => {
        vi.mocked(publishRender).mockResolvedValue({
            status: 'published',
            render: published('2027-01-02'),
        });

        const res = await publish({
            updatedAt: unpublished().updatedAt,
            publishDate: '2027-01-02',
        });

        expect(res.status).toBe(200);
        expect(vi.mocked(publishRender).mock.calls[0]?.[3]).toEqual({
            slug: 'sherese-camping',
            basePath: '/2027/renders/sherese-camping/',
            publishDate: '2027-01-02',
        });
        expect(lastAudit()).toMatchObject({ details: { scheduled: true } });
    });

    it('answers 400 for a date before today, without touching R2', async () => {
        const res = await publish({
            updatedAt: unpublished().updatedAt,
            publishDate: '2026-11-27',
        });

        expect(res.status).toBe(400);
        expect(bucket.put).not.toHaveBeenCalled();
        expect(publishRender).not.toHaveBeenCalled();
    });

    it("adds a prefix of the id to the slug when the year's folder is taken", async () => {
        vi.mocked(basePathTaken).mockResolvedValueOnce(true);
        vi.mocked(publishRender).mockResolvedValue({
            status: 'published',
            render: published('2026-11-28', 'sherese-camping-59ff6ab1'),
        });

        await publish({
            updatedAt: unpublished().updatedAt,
            publishDate: null,
        });

        expect(vi.mocked(publishRender).mock.calls[0]?.[3]).toMatchObject({
            slug: 'sherese-camping-59ff6ab1',
            basePath: '/2026/renders/sherese-camping-59ff6ab1/',
        });
    });

    it('answers 409 before the image was uploaded', async () => {
        bucket.list.mockResolvedValue({ objects: [] });

        const res = await publish({
            updatedAt: unpublished().updatedAt,
            publishDate: null,
        });

        expect(res.status).toBe(409);
        expect(publishRender).not.toHaveBeenCalled();
        expect(lastAudit()).toMatchObject({ details: { reason: 'no_image' } });
    });

    it('answers 409 until the preview and thumbnail are uploaded', async () => {
        bucket.list.mockResolvedValue({
            objects: [{ key: STAGED_KEY }, { key: PREVIEW_KEY }],
        });

        const res = await publish({
            updatedAt: unpublished().updatedAt,
            publishDate: null,
        });

        expect(res.status).toBe(409);
        expect(bucket.put).not.toHaveBeenCalled();
        expect(publishRender).not.toHaveBeenCalled();
        expect(lastAudit()).toMatchObject({
            details: { reason: 'no_variants', missing: ['thumbnail'] },
        });
    });

    it('answers 409 for a render that is already published', async () => {
        vi.mocked(getRender).mockResolvedValue(render());

        const res = await publish({
            updatedAt: render().updatedAt,
            publishDate: null,
        });

        expect(res.status).toBe(409);
        expect(bucket.put).not.toHaveBeenCalled();
    });

    it('answers 409 for a stale version, without touching R2', async () => {
        const res = await publish({
            updatedAt: '2026-01-01T00:00:00+00:00',
            publishDate: null,
        });

        expect(res.status).toBe(409);
        expect(bucket.put).not.toHaveBeenCalled();
    });

    it('removes the copies and keeps the staged files when the row changed mid-publish', async () => {
        vi.mocked(publishRender).mockResolvedValue({ status: 'conflict' });

        const res = await publish({
            updatedAt: unpublished().updatedAt,
            publishDate: null,
        });

        expect(res.status).toBe(409);
        expect(bucket.delete).toHaveBeenCalledTimes(1);
        expect(bucket.delete).toHaveBeenCalledWith([
            'creations/2026/renders/sherese-camping/sherese-camping.png',
            'creations/2026/renders/sherese-camping/preview.webp',
            'creations/2026/renders/sherese-camping/thumbnail.webp',
        ]);
    });

    it('removes the copies, keeps the staged files and answers 500 when saving the row fails', async () => {
        vi.mocked(publishRender).mockRejectedValue(new Error('Neon is down'));

        const res = await publish({
            updatedAt: unpublished().updatedAt,
            publishDate: null,
        });

        expect(res.status).toBe(500);
        expect(bucket.delete).toHaveBeenCalledTimes(1);
        expect(bucket.delete).toHaveBeenCalledWith([
            'creations/2026/renders/sherese-camping/sherese-camping.png',
            'creations/2026/renders/sherese-camping/preview.webp',
            'creations/2026/renders/sherese-camping/thumbnail.webp',
        ]);
        expect(lastAudit()).toMatchObject({
            action: 'render.publish',
            result: 'failure',
            details: {
                reason: 'db_error',
                id: RENDER_ID,
                basePath: '/2026/renders/sherese-camping/',
                message: 'Neon is down',
            },
        });
    });

    it('removes the copies already made and answers 502 when a copy fails partway', async () => {
        bucket.put
            .mockResolvedValueOnce(undefined)
            .mockRejectedValueOnce(new Error('R2 is down'));

        const res = await publish({
            updatedAt: unpublished().updatedAt,
            publishDate: null,
        });

        expect(res.status).toBe(502);
        expect(publishRender).not.toHaveBeenCalled();
        expect(bucket.put).toHaveBeenCalledTimes(2);
        expect(bucket.delete).toHaveBeenCalledTimes(1);
        expect(bucket.delete).toHaveBeenCalledWith([
            'creations/2026/renders/sherese-camping/sherese-camping.png',
            'creations/2026/renders/sherese-camping/preview.webp',
        ]);
        expect(lastAudit()).toMatchObject({
            action: 'render.publish',
            result: 'failure',
            details: {
                reason: 'r2_error',
                id: RENDER_ID,
                basePath: '/2026/renders/sherese-camping/',
                message: 'R2 is down',
            },
        });
    });

    it('still answers 502 when the partial copies cannot be removed', async () => {
        bucket.put.mockRejectedValueOnce(new Error('R2 is down'));
        bucket.delete.mockRejectedValueOnce(new Error('Still down'));

        const res = await publish({
            updatedAt: unpublished().updatedAt,
            publishDate: null,
        });

        expect(res.status).toBe(502);
        expect(lastAudit()).toMatchObject({
            result: 'failure',
            details: { reason: 'r2_error' },
        });
    });

    it('answers the published render when the staged files cannot be removed', async () => {
        vi.mocked(publishRender).mockResolvedValue({
            status: 'published',
            render: published('2026-11-28'),
        });
        bucket.delete.mockRejectedValueOnce(new Error('R2 is down'));

        const res = await publish({
            updatedAt: unpublished().updatedAt,
            publishDate: null,
        });

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual(published('2026-11-28'));
        expect(lastAudit()).toMatchObject({
            action: 'render.publish',
            result: 'success',
            details: { id: RENDER_ID, stagingLeft: true },
        });
    });

    describe('while another request may publish it', () => {
        const PLAIN = 'creations/2026/renders/sherese-camping/';
        const OTHER_ID = '0b8d2d54-6c1e-4a52-9a0c-3f7e2f9c1d11';

        /** R2 holding `held` in the year's plain folder, and the staged files. */
        function holding(held: { key: string; customMetadata?: object }[]) {
            bucket.list.mockImplementation(async ({ prefix }) => ({
                objects: prefix.startsWith('staging/')
                    ? [
                          { key: STAGED_KEY },
                          { key: PREVIEW_KEY },
                          { key: THUMBNAIL_KEY },
                      ]
                    : prefix === PLAIN
                      ? held
                      : [],
                truncated: false,
            }));
        }

        it("answers 409 without touching R2 while another request holds the render's lock", async () => {
            vi.mocked(lockRender).mockResolvedValue(false);

            const res = await publish({
                updatedAt: unpublished().updatedAt,
                publishDate: null,
            });

            expect(res.status).toBe(409);
            expect(getRender).not.toHaveBeenCalled();
            expect(bucket.list).not.toHaveBeenCalled();
            expect(bucket.put).not.toHaveBeenCalled();
            expect(publishRender).not.toHaveBeenCalled();
            expect(lastAudit()).toMatchObject({
                action: 'render.publish',
                result: 'failure',
                details: { reason: 'busy', id: RENDER_ID },
            });
        });

        it('reads the render under its lock, in a transaction, and saves the row in a savepoint', async () => {
            vi.mocked(publishRender).mockResolvedValue({
                status: 'published',
                render: published('2026-11-28'),
            });

            await publish({
                updatedAt: unpublished().updatedAt,
                publishDate: null,
            });

            expect(inTransaction).toHaveBeenCalledWith(
                db,
                expect.any(Function),
            );
            expect(lockRender).toHaveBeenCalledWith(db, RENDER_ID);
            expect(
                vi.mocked(lockRender).mock.invocationCallOrder[0],
            ).toBeLessThan(vi.mocked(getRender).mock.invocationCallOrder[0]!);
            expect(inSavepoint).toHaveBeenCalledTimes(1);
        });

        it('checks the folder under its lock', async () => {
            vi.mocked(publishRender).mockResolvedValue({
                status: 'published',
                render: published('2026-11-28'),
            });

            await publish({
                updatedAt: unpublished().updatedAt,
                publishDate: null,
            });

            expect(lockBasePath).toHaveBeenCalledWith(
                db,
                '/2026/renders/sherese-camping/',
            );
            expect(
                vi.mocked(lockBasePath).mock.invocationCallOrder[0],
            ).toBeLessThan(
                vi.mocked(basePathTaken).mock.invocationCallOrder[0]!,
            );
            expect(bucket.list).toHaveBeenCalledWith({
                prefix: PLAIN,
                cursor: undefined,
                include: ['customMetadata'],
            });
        });

        it("stamps each copy with the render's id", async () => {
            vi.mocked(publishRender).mockResolvedValue({
                status: 'published',
                render: published('2026-11-28'),
            });

            await publish({
                updatedAt: unpublished().updatedAt,
                publishDate: null,
            });

            expect(bucket.put).toHaveBeenCalledTimes(3);
            for (const call of bucket.put.mock.calls) {
                expect(call[2]).toMatchObject({
                    customMetadata: { renderId: RENDER_ID },
                });
            }
        });

        it.each([
            ["another render's files", { renderId: OTHER_ID }],
            ['files with no render id', undefined],
        ])(
            'takes the id-prefixed folder when the plain one holds %s',
            async (_, customMetadata) => {
                holding([{ key: `${PLAIN}preview.webp`, customMetadata }]);
                vi.mocked(publishRender).mockResolvedValue({
                    status: 'published',
                    render: published('2026-11-28', 'sherese-camping-59ff6ab1'),
                });

                const res = await publish({
                    updatedAt: unpublished().updatedAt,
                    publishDate: null,
                });

                expect(res.status).toBe(200);
                expect(lockBasePath).toHaveBeenCalledWith(
                    db,
                    '/2026/renders/sherese-camping-59ff6ab1/',
                );
                expect(
                    vi.mocked(publishRender).mock.calls[0]?.[3],
                ).toMatchObject({
                    slug: 'sherese-camping-59ff6ab1',
                    basePath: '/2026/renders/sherese-camping-59ff6ab1/',
                });
                expect(
                    bucket.put.mock.calls.every((call) =>
                        String(call[0]).startsWith(
                            'creations/2026/renders/sherese-camping-59ff6ab1/',
                        ),
                    ),
                ).toBe(true);
            },
        );

        it('publishes into a folder holding only its own leftover copies', async () => {
            holding([
                {
                    key: `${PLAIN}preview.webp`,
                    customMetadata: { renderId: RENDER_ID },
                },
            ]);
            vi.mocked(publishRender).mockResolvedValue({
                status: 'published',
                render: published('2026-11-28'),
            });

            await publish({
                updatedAt: unpublished().updatedAt,
                publishDate: null,
            });

            expect(vi.mocked(publishRender).mock.calls[0]?.[3]).toMatchObject({
                basePath: '/2026/renders/sherese-camping/',
            });
        });

        it('answers 409 without copying when both folders are taken', async () => {
            vi.mocked(basePathTaken)
                .mockResolvedValueOnce(true)
                .mockResolvedValueOnce(true);

            const res = await publish({
                updatedAt: unpublished().updatedAt,
                publishDate: null,
            });

            expect(res.status).toBe(409);
            expect(bucket.put).not.toHaveBeenCalled();
            expect(publishRender).not.toHaveBeenCalled();
            expect(lastAudit()).toMatchObject({
                details: {
                    reason: 'path_taken',
                    basePath: '/2026/renders/sherese-camping-59ff6ab1/',
                },
            });
        });

        it('removes the copies and keeps the staged files when the transaction cannot commit', async () => {
            vi.mocked(publishRender).mockResolvedValue({
                status: 'published',
                render: published('2026-11-28'),
            });
            vi.mocked(inTransaction).mockImplementation(async (_db, work) => {
                await work();
                throw new Error('Commit failed');
            });

            const res = await publish({
                updatedAt: unpublished().updatedAt,
                publishDate: null,
            });

            expect(res.status).toBe(500);
            expect(bucket.delete).toHaveBeenCalledTimes(1);
            expect(bucket.delete).toHaveBeenCalledWith([
                `${PLAIN}sherese-camping.png`,
                `${PLAIN}preview.webp`,
                `${PLAIN}thumbnail.webp`,
            ]);
            expect(lastAudit()).toMatchObject({
                result: 'failure',
                details: { reason: 'internal', message: 'Commit failed' },
            });
        });
    });

    it('needs a session', async () => {
        const res = await publish(
            { updatedAt: unpublished().updatedAt, publishDate: null },
            { signedIn: false },
        );

        expect(res.status).toBe(401);
        expect(publishRender).not.toHaveBeenCalled();
    });
});

describe('/v2/admin/renders/{id}/publish schedule changes', () => {
    const bucket = {
        list: vi.fn(),
        get: vi.fn(),
        put: vi.fn(),
        delete: vi.fn(),
    };
    const bucketEnv = { ASSETS_BUCKET: bucket } as unknown as Env;
    const FOLDER = 'creations/2026/renders/sherese-camping/';
    const FILES = [
        `${FOLDER}sherese-camping.png`,
        `${FOLDER}preview.webp`,
        `${FOLDER}thumbnail.webp`,
    ];

    /** {@link unpublished} after it was scheduled for later this year. */
    function pending(overrides: Partial<RenderResponse> = {}): RenderResponse {
        return {
            ...unpublished(),
            publishDate: '2026-12-20',
            basePath: '/2026/renders/sherese-camping/',
            ...overrides,
        };
    }

    beforeEach(() => {
        stubFixedLengthStream();
        vi.mocked(getRender).mockResolvedValue(pending());
        vi.mocked(currentDate).mockResolvedValue('2026-11-28');
        vi.mocked(basePathTaken).mockResolvedValue(false);
        // Its files in its folder, and nothing in any other
        bucket.list.mockImplementation(async ({ prefix }) => ({
            objects: prefix === FOLDER ? FILES.map((key) => ({ key })) : [],
            truncated: false,
        }));
        bucket.get.mockImplementation(async () => ({
            body: new Blob(['bytes']).stream(),
            size: 5,
            httpMetadata: { contentType: 'image/png' },
            customMetadata: {},
        }));
    });

    function send(
        method: 'PATCH' | 'DELETE',
        body: unknown,
        { signedIn = true } = {},
    ) {
        const headers: Record<string, string> = {
            Origin: ORIGIN,
            'Content-Type': 'application/json',
        };
        if (signedIn) headers.Cookie = `${COOKIE}=${token}`;
        return createApp().request(
            `/v2/admin/renders/${RENDER_ID}/publish`,
            { method, headers, body: JSON.stringify(body) },
            bucketEnv,
        );
    }

    const reschedule = (publishDate: string | null) =>
        send('PATCH', { updatedAt: pending().updatedAt, publishDate });
    const unschedule = () => send('DELETE', { updatedAt: pending().updatedAt });

    describe('PATCH', () => {
        it('changes only the date within the same year, without touching R2', async () => {
            const saved = pending({ publishDate: '2026-12-24' });
            vi.mocked(reschedulePublish).mockResolvedValue({
                status: 'rescheduled',
                render: saved,
            });

            const res = await reschedule('2026-12-24');

            expect(res.status).toBe(200);
            expect(await res.json()).toEqual(saved);
            expect(reschedulePublish).toHaveBeenCalledWith(
                db,
                RENDER_ID,
                pending().updatedAt,
                {
                    slug: 'sherese-camping',
                    basePath: '/2026/renders/sherese-camping/',
                    publishDate: '2026-12-24',
                },
            );
            expect(bucket.list).not.toHaveBeenCalled();
            expect(bucket.put).not.toHaveBeenCalled();
            expect(lastAudit()).toMatchObject({
                action: 'render.reschedule',
                result: 'success',
                details: {
                    id: RENDER_ID,
                    from: '2026-12-20',
                    publishDate: '2026-12-24',
                    scheduled: true,
                },
            });
        });

        it('publishes today without a date', async () => {
            vi.mocked(reschedulePublish).mockResolvedValue({
                status: 'rescheduled',
                render: pending({ publishDate: '2026-11-28' }),
            });

            const res = await reschedule(null);

            expect(res.status).toBe(200);
            expect(
                vi.mocked(reschedulePublish).mock.calls[0]?.[3].publishDate,
            ).toBe('2026-11-28');
            expect(lastAudit()).toMatchObject({
                details: { scheduled: false },
            });
        });

        it("moves the files to another year's folder, then clears the old one", async () => {
            vi.mocked(reschedulePublish).mockResolvedValue({
                status: 'rescheduled',
                render: pending({
                    publishDate: '2027-01-05',
                    basePath: '/2027/renders/sherese-camping/',
                }),
            });

            const res = await reschedule('2027-01-05');

            expect(res.status).toBe(200);
            expect(bucket.list).toHaveBeenCalledWith({ prefix: FOLDER });
            expect(bucket.put.mock.calls.map((call) => call[0])).toEqual([
                'creations/2027/renders/sherese-camping/sherese-camping.png',
                'creations/2027/renders/sherese-camping/preview.webp',
                'creations/2027/renders/sherese-camping/thumbnail.webp',
            ]);
            expect(vi.mocked(reschedulePublish).mock.calls[0]?.[3]).toEqual({
                slug: 'sherese-camping',
                basePath: '/2027/renders/sherese-camping/',
                publishDate: '2027-01-05',
            });
            expect(bucket.delete).toHaveBeenCalledWith(FILES);
            expect(lastAudit()).toMatchObject({
                action: 'render.reschedule',
                result: 'success',
                details: { basePath: '/2027/renders/sherese-camping/' },
            });
        });

        it("drops the id prefix a taken folder gave it when the new year's is free", async () => {
            vi.mocked(getRender).mockResolvedValue(
                pending({
                    slug: 'sherese-camping-59ff6ab1',
                    basePath: '/2026/renders/sherese-camping-59ff6ab1/',
                }),
            );
            bucket.list.mockResolvedValue({ objects: [] });
            vi.mocked(reschedulePublish).mockResolvedValue({
                status: 'rescheduled',
                render: pending(),
            });

            await reschedule('2027-01-05');

            expect(vi.mocked(reschedulePublish).mock.calls[0]?.[3]).toEqual({
                slug: 'sherese-camping',
                basePath: '/2027/renders/sherese-camping/',
                publishDate: '2027-01-05',
            });
        });

        it("answers 409 when both of the new year's folders are taken", async () => {
            vi.mocked(basePathTaken).mockResolvedValue(true);

            const res = await reschedule('2027-01-05');

            expect(res.status).toBe(409);
            expect(bucket.put).not.toHaveBeenCalled();
            expect(reschedulePublish).not.toHaveBeenCalled();
        });

        it('answers 400 for a date before today', async () => {
            const res = await reschedule('2026-11-27');

            expect(res.status).toBe(400);
            expect(reschedulePublish).not.toHaveBeenCalled();
        });

        it('answers 409 once its date has come', async () => {
            vi.mocked(getRender).mockResolvedValue(
                pending({ publishDate: '2026-11-28' }),
            );

            const res = await reschedule('2026-12-24');

            expect(res.status).toBe(409);
            expect(reschedulePublish).not.toHaveBeenCalled();
            expect(lastAudit()).toMatchObject({
                details: { reason: 'public', id: RENDER_ID },
            });
        });

        it('answers 409 for an unpublished render', async () => {
            vi.mocked(getRender).mockResolvedValue(unpublished());

            const res = await reschedule('2026-12-24');

            expect(res.status).toBe(409);
            expect(lastAudit()).toMatchObject({
                details: { reason: 'unpublished' },
            });
        });

        it('answers 409 for a render scheduled for deletion', async () => {
            vi.mocked(getRender).mockResolvedValue(
                pending({ deleteAfter: '2026-12-05T19:00:00+00:00' }),
            );

            const res = await reschedule('2026-12-24');

            expect(res.status).toBe(409);
            expect(lastAudit()).toMatchObject({
                details: { reason: 'deleted' },
            });
        });

        it('answers 409 for a stale version', async () => {
            const res = await send('PATCH', {
                updatedAt: '2026-01-01T00:00:00+00:00',
                publishDate: '2026-12-24',
            });

            expect(res.status).toBe(409);
            expect(reschedulePublish).not.toHaveBeenCalled();
        });

        it('removes the copies when the row changed mid-move, leaving the old folder', async () => {
            vi.mocked(reschedulePublish).mockResolvedValue({
                status: 'conflict',
            });

            const res = await reschedule('2027-01-05');

            expect(res.status).toBe(409);
            expect(bucket.delete).toHaveBeenCalledTimes(1);
            expect(bucket.delete).toHaveBeenCalledWith([
                'creations/2027/renders/sherese-camping/sherese-camping.png',
                'creations/2027/renders/sherese-camping/preview.webp',
                'creations/2027/renders/sherese-camping/thumbnail.webp',
            ]);
        });

        it('removes the copies and answers 500 when saving the row fails, leaving the old folder', async () => {
            vi.mocked(reschedulePublish).mockRejectedValue(
                new Error('Neon is down'),
            );

            const res = await reschedule('2027-01-05');

            expect(res.status).toBe(500);
            expect(bucket.delete).toHaveBeenCalledTimes(1);
            expect(bucket.delete).toHaveBeenCalledWith([
                'creations/2027/renders/sherese-camping/sherese-camping.png',
                'creations/2027/renders/sherese-camping/preview.webp',
                'creations/2027/renders/sherese-camping/thumbnail.webp',
            ]);
            expect(lastAudit()).toMatchObject({
                action: 'render.reschedule',
                result: 'failure',
                details: {
                    reason: 'db_error',
                    id: RENDER_ID,
                    message: 'Neon is down',
                },
            });
        });

        it('removes the copies already made and answers 502 when a copy fails', async () => {
            bucket.put
                .mockResolvedValueOnce(undefined)
                .mockRejectedValueOnce(new Error('R2 is down'));

            const res = await reschedule('2027-01-05');

            expect(res.status).toBe(502);
            expect(reschedulePublish).not.toHaveBeenCalled();
            expect(bucket.delete).toHaveBeenCalledWith([
                'creations/2027/renders/sherese-camping/sherese-camping.png',
                'creations/2027/renders/sherese-camping/preview.webp',
            ]);
            expect(lastAudit()).toMatchObject({
                action: 'render.reschedule',
                result: 'failure',
                details: { reason: 'r2_error', message: 'R2 is down' },
            });
        });

        it('answers the render when the old folder cannot be cleared', async () => {
            vi.mocked(reschedulePublish).mockResolvedValue({
                status: 'rescheduled',
                render: pending(),
            });
            bucket.delete.mockRejectedValueOnce(new Error('R2 is down'));

            const res = await reschedule('2027-01-05');

            expect(res.status).toBe(200);
            expect(lastAudit()).toMatchObject({
                result: 'success',
                details: { filesLeft: true },
            });
        });

        it('needs a session', async () => {
            const res = await send(
                'PATCH',
                { updatedAt: pending().updatedAt, publishDate: null },
                { signedIn: false },
            );

            expect(res.status).toBe(401);
            expect(reschedulePublish).not.toHaveBeenCalled();
        });
    });

    describe('while another request may change it', () => {
        it.each([
            ['PATCH', 'render.reschedule'],
            ['DELETE', 'render.unschedule'],
        ] as const)(
            "%s answers 409 without touching R2 while another request holds the render's lock",
            async (method, action) => {
                vi.mocked(lockRender).mockResolvedValue(false);

                const res =
                    method === 'PATCH'
                        ? await reschedule('2027-01-05')
                        : await unschedule();

                expect(res.status).toBe(409);
                expect(getRender).not.toHaveBeenCalled();
                expect(bucket.list).not.toHaveBeenCalled();
                expect(reschedulePublish).not.toHaveBeenCalled();
                expect(lastAudit()).toMatchObject({
                    action,
                    result: 'failure',
                    details: { reason: 'busy', id: RENDER_ID },
                });
            },
        );

        it('reads the render under its lock and saves a move in a savepoint', async () => {
            vi.mocked(reschedulePublish).mockResolvedValue({
                status: 'rescheduled',
                render: unpublished(),
            });

            await unschedule();

            expect(inTransaction).toHaveBeenCalledWith(
                db,
                expect.any(Function),
            );
            expect(
                vi.mocked(lockRender).mock.invocationCallOrder[0],
            ).toBeLessThan(vi.mocked(getRender).mock.invocationCallOrder[0]!);
            expect(inSavepoint).toHaveBeenCalledTimes(1);
        });

        it("moves into the id-prefixed folder when the new year's holds another render's files", async () => {
            const target = 'creations/2027/renders/sherese-camping/';
            bucket.list.mockImplementation(async ({ prefix }) => ({
                objects:
                    prefix === FOLDER
                        ? FILES.map((key) => ({ key }))
                        : prefix === target
                          ? [
                                {
                                    key: `${target}preview.webp`,
                                    customMetadata: {
                                        renderId:
                                            '0b8d2d54-6c1e-4a52-9a0c-3f7e2f9c1d11',
                                    },
                                },
                            ]
                          : [],
                truncated: false,
            }));
            vi.mocked(reschedulePublish).mockResolvedValue({
                status: 'rescheduled',
                render: pending(),
            });

            const res = await reschedule('2027-01-05');

            expect(res.status).toBe(200);
            expect(vi.mocked(reschedulePublish).mock.calls[0]?.[3]).toEqual({
                slug: 'sherese-camping-59ff6ab1',
                basePath: '/2027/renders/sherese-camping-59ff6ab1/',
                publishDate: '2027-01-05',
            });
            for (const call of bucket.put.mock.calls) {
                expect(call[2]).toMatchObject({
                    customMetadata: { renderId: RENDER_ID },
                });
            }
        });

        it('removes the copies and keeps the old folder when the transaction cannot commit', async () => {
            vi.mocked(reschedulePublish).mockResolvedValue({
                status: 'rescheduled',
                render: pending({
                    publishDate: '2027-01-05',
                    basePath: '/2027/renders/sherese-camping/',
                }),
            });
            vi.mocked(inTransaction).mockImplementation(async (_db, work) => {
                await work();
                throw new Error('Commit failed');
            });

            const res = await reschedule('2027-01-05');

            expect(res.status).toBe(500);
            expect(bucket.delete).toHaveBeenCalledTimes(1);
            expect(bucket.delete).toHaveBeenCalledWith([
                'creations/2027/renders/sherese-camping/sherese-camping.png',
                'creations/2027/renders/sherese-camping/preview.webp',
                'creations/2027/renders/sherese-camping/thumbnail.webp',
            ]);
        });
    });

    describe('DELETE', () => {
        it('moves the files back to staging and unpublishes it', async () => {
            vi.mocked(reschedulePublish).mockResolvedValue({
                status: 'rescheduled',
                render: unpublished(),
            });

            const res = await unschedule();

            expect(res.status).toBe(200);
            expect(await res.json()).toEqual(unpublished());
            expect(bucket.put.mock.calls.map((call) => call[0])).toEqual([
                STAGED_KEY,
                `staging/renders/${RENDER_ID}/preview.webp`,
                `staging/renders/${RENDER_ID}/thumbnail.webp`,
            ]);
            expect(reschedulePublish).toHaveBeenCalledWith(
                db,
                RENDER_ID,
                pending().updatedAt,
                { slug: 'sherese-camping', basePath: null, publishDate: null },
            );
            expect(bucket.delete).toHaveBeenCalledWith(FILES);
            expect(lastAudit()).toMatchObject({
                action: 'render.unschedule',
                result: 'success',
                details: {
                    id: RENDER_ID,
                    from: '2026-12-20',
                    basePath: '/2026/renders/sherese-camping/',
                },
            });
        });

        it('removes the staged copies and answers 500 when saving the row fails', async () => {
            vi.mocked(reschedulePublish).mockRejectedValue(
                new Error('Neon is down'),
            );

            const res = await unschedule();

            expect(res.status).toBe(500);
            expect(bucket.delete).toHaveBeenCalledTimes(1);
            expect(bucket.delete).toHaveBeenCalledWith([
                STAGED_KEY,
                `staging/renders/${RENDER_ID}/preview.webp`,
                `staging/renders/${RENDER_ID}/thumbnail.webp`,
            ]);
            expect(lastAudit()).toMatchObject({
                action: 'render.unschedule',
                result: 'failure',
                details: { reason: 'db_error', message: 'Neon is down' },
            });
        });

        it('drops the id prefix a taken folder gave its slug', async () => {
            vi.mocked(getRender).mockResolvedValue(
                pending({
                    slug: 'sherese-camping-59ff6ab1',
                    basePath: '/2026/renders/sherese-camping-59ff6ab1/',
                }),
            );
            vi.mocked(reschedulePublish).mockResolvedValue({
                status: 'rescheduled',
                render: unpublished(),
            });

            await unschedule();

            expect(vi.mocked(reschedulePublish).mock.calls[0]?.[3].slug).toBe(
                'sherese-camping',
            );
        });

        it('answers 409 once its date has come, without touching R2', async () => {
            vi.mocked(getRender).mockResolvedValue(render());

            const res = await unschedule();

            expect(res.status).toBe(409);
            expect(bucket.list).not.toHaveBeenCalled();
            expect(lastAudit()).toMatchObject({
                action: 'render.unschedule',
                details: { reason: 'public' },
            });
        });

        it('answers 400 without the row version', async () => {
            const res = await send('DELETE', {});

            expect(res.status).toBe(400);
            expect(getRender).not.toHaveBeenCalled();
        });

        it('needs a session', async () => {
            const res = await send(
                'DELETE',
                { updatedAt: pending().updatedAt },
                { signedIn: false },
            );

            expect(res.status).toBe(401);
        });
    });
});

describe('cache purges after render changes', () => {
    const bucket = {
        head: vi.fn(),
        list: vi.fn(),
        get: vi.fn(),
        put: vi.fn(),
        delete: vi.fn(),
    };
    const purgeEnv = {
        ASSETS_BUCKET: bucket,
        ASSETS_ORIGIN: 'https://assets.sedaia-designs.org',
        CF_ZONE_ID: 'zone',
        CF_CACHE_PURGE_TOKEN: 'token',
    } as unknown as Env;
    const PURGE_URL =
        'https://api.cloudflare.com/client/v4/zones/zone/purge_cache';
    const FOLDER = 'creations/2026/renders/sherese-camping-with-friends/';
    const fetchMock = vi.fn();

    beforeEach(() => {
        stubFixedLengthStream();
        vi.stubGlobal('fetch', fetchMock);
        fetchMock.mockImplementation(async () =>
            Response.json({ success: true }),
        );
    });

    afterEach(() => vi.unstubAllGlobals());

    /** The bodies of the purge requests sent, in order. */
    function purges() {
        return fetchMock.mock.calls.map(([url, init]) => {
            expect(url).toBe(PURGE_URL);
            return JSON.parse((init as RequestInit).body as string);
        });
    }

    function send(method: string, path: string, body: unknown) {
        return createApp().request(
            `/v2/admin/renders/${RENDER_ID}${path}`,
            {
                method,
                headers: {
                    Origin: ORIGIN,
                    Cookie: `${COOKIE}=${token}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(body),
            },
            purgeEnv,
        );
    }

    const edit = {
        updatedAt: render().updatedAt,
        displayName: 'Sherese Camping',
        description: 'A campfire in the Taiga',
        imageAlt: null,
        tags: [],
        hidden: true,
        mature: false,
    };

    it("purges the catalog's tag after a published render is edited", async () => {
        vi.mocked(updateRender).mockResolvedValue({
            status: 'updated',
            render: { ...render(), hidden: true },
        });

        const res = await send('PATCH', '', edit);

        expect(res.status).toBe(200);
        expect(purges()).toEqual([{ tags: ['catalog-renders'] }]);
    });

    it('purges nothing after an unpublished render is edited', async () => {
        vi.mocked(updateRender).mockResolvedValue({
            status: 'updated',
            render: unpublished(),
        });

        const res = await send('PATCH', '', edit);

        expect(res.status).toBe(200);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("purges a published render's replaced variant by URL", async () => {
        vi.mocked(getRender).mockResolvedValue(render());
        bucket.head.mockResolvedValue({});
        const file = webpFile(1920, 1080);

        const res = await createApp().request(
            `/v2/admin/renders/${RENDER_ID}/image/preview`,
            {
                method: 'PUT',
                headers: {
                    Origin: ORIGIN,
                    Cookie: `${COOKIE}=${token}`,
                    'Content-Type': 'image/webp',
                    'Content-Length': String(file.byteLength),
                },
                body: file,
            },
            purgeEnv,
        );

        expect(res.status).toBe(204);
        expect(purges()).toEqual([
            {
                files: [
                    `https://assets.sedaia-designs.org/${FOLDER}preview.webp`,
                ],
            },
        ]);
    });

    it('purges the CDN URL of a variant removed from a folder its render left during the upload', async () => {
        vi.mocked(getRender)
            .mockResolvedValueOnce(render())
            .mockResolvedValueOnce({
                ...render(),
                basePath: '/2027/renders/sherese-camping-with-friends/',
            });
        bucket.head.mockResolvedValue({});
        const file = webpFile(1920, 1080);

        const res = await createApp().request(
            `/v2/admin/renders/${RENDER_ID}/image/preview`,
            {
                method: 'PUT',
                headers: {
                    Origin: ORIGIN,
                    Cookie: `${COOKIE}=${token}`,
                    'Content-Type': 'image/webp',
                    'Content-Length': String(file.byteLength),
                },
                body: file,
            },
            purgeEnv,
        );

        expect(res.status).toBe(409);
        expect(bucket.delete).toHaveBeenCalledWith(`${FOLDER}preview.webp`);
        expect(purges()).toEqual([
            {
                files: [
                    `https://assets.sedaia-designs.org/${FOLDER}preview.webp`,
                ],
            },
        ]);
    });

    it("purges the catalog's tag and the old CDN URLs after an unschedule", async () => {
        const files = [`${FOLDER}preview.webp`, `${FOLDER}thumbnail.webp`];
        vi.mocked(getRender).mockResolvedValue({
            ...render(),
            publishDate: '2026-12-20',
        });
        vi.mocked(currentDate).mockResolvedValue('2026-11-28');
        bucket.list.mockResolvedValue({
            objects: files.map((key) => ({ key })),
        });
        bucket.get.mockImplementation(async () => ({
            body: new Blob(['bytes']).stream(),
            size: 5,
            httpMetadata: { contentType: 'image/webp' },
            customMetadata: {},
        }));
        vi.mocked(reschedulePublish).mockResolvedValue({
            status: 'rescheduled',
            render: unpublished(),
        });

        const res = await send('DELETE', '/publish', {
            updatedAt: render().updatedAt,
        });

        expect(res.status).toBe(200);
        expect(purges()).toEqual([
            { tags: ['catalog-renders'] },
            {
                files: files.map(
                    (key) => `https://assets.sedaia-designs.org/${key}`,
                ),
            },
        ]);
    });

    it('purges the removed CDN URLs, not the staged ones, after an immediate delete', async () => {
        vi.mocked(consumeDanger).mockResolvedValue(true);
        vi.mocked(deleteRender).mockResolvedValue({
            status: 'due',
            render: scheduled(),
        });
        vi.mocked(purgeRender).mockResolvedValue(true);
        bucket.list.mockImplementation(async ({ prefix }) => ({
            objects: [{ key: `${prefix}preview.webp` }],
            truncated: false,
        }));

        const res = await send('DELETE', '', {
            slug: render().slug,
        });

        expect(res.status).toBe(204);
        expect(purges()).toEqual([
            { tags: ['catalog-renders'] },
            {
                files: [
                    `https://assets.sedaia-designs.org/${FOLDER}preview.webp`,
                ],
            },
        ]);
    });

    it('audits a failed purge without failing the change', async () => {
        vi.mocked(updateRender).mockResolvedValue({
            status: 'updated',
            render: render(),
        });
        fetchMock.mockResolvedValue(
            Response.json(
                { success: false, errors: [{ message: 'Invalid token' }] },
                { status: 403 },
            ),
        );

        const res = await send('PATCH', '', edit);

        expect(res.status).toBe(200);
        expect(lastAudit()).toMatchObject({
            action: 'catalog.cache.purge',
            result: 'failure',
            details: {
                id: RENDER_ID,
                tags: ['catalog-renders'],
                keys: [],
                message: 'Invalid token',
            },
        });
    });
});
