import { ApiError } from '@sedaia/api';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    auditErrorMessage,
    getAuditEntry,
    listAuditEntries,
    postAuditReview,
    revokeAuditSession,
} from './index';

function answer(status: number, body?: unknown) {
    const fetch = vi.fn(() =>
        Promise.resolve(
            new Response(body === undefined ? null : JSON.stringify(body), {
                status,
                headers: { 'Content-Type': 'application/json' },
            }),
        ),
    );
    vi.stubGlobal('fetch', fetch);
    return fetch;
}

/** The URL and init of the first call. */
function call(fetch: ReturnType<typeof answer>) {
    return fetch.mock.calls[0] as unknown as [string, RequestInit];
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('audit calls', () => {
    const page = { entries: [], nextBefore: null };

    it('lists the first page of 50', async () => {
        const fetch = answer(200, page);
        await expect(listAuditEntries({})).resolves.toEqual(page);
        const [url, init] = call(fetch);
        expect(url).toBe('/v2/admin/audit?limit=50');
        expect(init.method ?? 'GET').toBe('GET');
    });

    it('sends the filters and the page', async () => {
        const fetch = answer(200, page);
        await listAuditEntries(
            { action: 'auth.', from: '2026-12-01T00:00:00+02:00' },
            120,
        );
        expect(call(fetch)[0]).toBe(
            '/v2/admin/audit?action=auth.&from=2026-12-01T00%3A00%3A00%2B02%3A00&before=120&limit=50',
        );
    });

    it('gets one entry', async () => {
        const fetch = answer(200, { entry: { id: 7 }, reviews: [] });
        await expect(getAuditEntry(7)).resolves.toEqual({
            entry: { id: 7 },
            reviews: [],
        });
        expect(call(fetch)[0]).toBe('/v2/admin/audit/7');
    });

    it('posts a review as JSON', async () => {
        const fetch = answer(201, { review: { id: 1 } });
        const review = { status: 'reported' as const, note: 'Not me' };
        await postAuditReview(7, review);
        const [url, init] = call(fetch);
        expect(url).toBe('/v2/admin/audit/7/reviews');
        expect(init.method).toBe('POST');
        expect(JSON.parse(init.body as string)).toEqual(review);
    });

    it('signs a session out with a bodiless POST', async () => {
        const fetch = answer(204);
        await expect(revokeAuditSession(7)).resolves.toBeUndefined();
        const [url, init] = call(fetch);
        expect(url).toBe('/v2/admin/audit/7/revoke-session');
        expect(init.method).toBe('POST');
        expect(init.body).toBeUndefined();
    });

    it('leaves a step-up refusal as the ApiError, so a step-up wrapper can read it', async () => {
        answer(403, { error: 'Elevation required' });
        const failure = await revokeAuditSession(7).catch(
            (error: unknown) => error,
        );
        expect(failure).toBeInstanceOf(ApiError);
        expect((failure as ApiError).body).toEqual({
            error: 'Elevation required',
        });
    });

    it.each([
        [
            409,
            { error: 'That session has ended or changed token' },
            'That session has ended or changed token.',
        ],
        [
            409,
            { error: 'This is your own session; log out to end it' },
            'This is your own session; log out to end it.',
        ],
        [403, { error: 'Forbidden' }, "You aren't allowed to do that."],
        [
            429,
            { error: 'x' },
            'Too many attempts. Wait a minute, then try again.',
        ],
        [500, undefined, 'Could not save the review: 500'],
    ])('words a %i refusal', (status, body, message) => {
        expect(
            auditErrorMessage(
                new ApiError('Could not save the review', status, body),
            ),
        ).toBe(message);
    });
});
