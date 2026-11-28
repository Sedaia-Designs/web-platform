// Specs for GET /v2/admin/renders, /renders/tags and /renders/{id}, and PATCH and DELETE /renders/{id}.
import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '~/app';
import { SESSION_COOKIE_NAME } from '~/v2/admin/constants.ts';
import { useAdminDatabase } from '../lib/client.ts';
import {
    consumeDanger,
    getSession,
    touchSession,
    writeAudit,
    type SessionRow,
} from '../lib/sql.ts';
import { newSessionToken } from '../lib/tokens.ts';
import {
    deleteRender,
    getRender,
    listRenders,
    listRenderTags,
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
    deleteRender: vi.fn(),
    getRender: vi.fn(),
    listRenders: vi.fn(),
    listRenderTags: vi.fn(),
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
    vi.mocked(useAdminDatabase).mockResolvedValue(db as never);
    vi.mocked(getSession).mockResolvedValue(session());
    vi.mocked(touchSession).mockResolvedValue(
        new Date(Date.now() + 15 * 60_000),
    );
    ({ token } = await newSessionToken());
});

/** A live stage 2 session. */
function session(): SessionRow {
    return {
        user_id: '11111111-1111-1111-1111-111111111111',
        username: 'sakura',
        display_name: 'Sakura',
        role: 'user',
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
        hidden: false,
        mature: false,
    };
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

    function del(id: string, body: unknown, { signedIn = true } = {}) {
        const headers: Record<string, string> = {
            Origin: ORIGIN,
            'Content-Type': 'application/json',
        };
        if (signedIn) headers.Cookie = `${COOKIE}=${token}`;
        return createApp().request(
            `/v2/admin/renders/${id}`,
            { method: 'DELETE', headers, body: JSON.stringify(body) },
            env,
        );
    }

    function lastAudit() {
        return vi.mocked(writeAudit).mock.calls.at(-1)?.[1];
    }

    beforeEach(() => {
        vi.mocked(consumeDanger).mockResolvedValue(true);
    });

    it('deletes the render and answers 204', async () => {
        vi.mocked(deleteRender).mockResolvedValue({ status: 'deleted' });

        const res = await del(RENDER_ID, { slug: SLUG });

        expect(res.status).toBe(204);
        expect(deleteRender).toHaveBeenCalledWith(db, RENDER_ID, SLUG);
        expect(lastAudit()).toMatchObject({
            action: 'render.delete',
            result: 'success',
            details: { id: RENDER_ID, slug: SLUG },
        });
    });

    it('trims the typed slug', async () => {
        vi.mocked(deleteRender).mockResolvedValue({ status: 'deleted' });

        await del(RENDER_ID, { slug: `  ${SLUG} ` });

        expect(deleteRender).toHaveBeenCalledWith(db, RENDER_ID, SLUG);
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
