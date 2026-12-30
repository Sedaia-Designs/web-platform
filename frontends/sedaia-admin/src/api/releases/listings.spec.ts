import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    createListing,
    deleteListing,
    orderListings,
    patchListing,
    syncListing,
} from './listings';

function answer(status: number, body: unknown) {
    const fetch = vi.fn(() =>
        Promise.resolve(
            new Response(JSON.stringify(body), {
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

describe('listing calls', () => {
    it('adds a listing with POST under the project', async () => {
        const fetch = answer(201, [{ id: 'l' }]);
        const body = { platform: 'blender-extensions', fields: { a: 'b' } };
        await expect(createListing('my project', body)).resolves.toEqual([
            { id: 'l' },
        ]);
        const [url, init] = call(fetch);
        expect(url).toMatch(/\/releases\/projects\/my%20project\/listings$/);
        expect(init.method).toBe('POST');
        expect(JSON.parse(init.body as string)).toEqual(body);
    });

    it('saves a listing with PATCH under its id', async () => {
        const fetch = answer(200, []);
        await patchListing('p', 'l1', {
            updatedAt: '2026-12-01T00:00:00.000Z',
            hidden: true,
        });
        const [url, init] = call(fetch);
        expect(url).toMatch(/\/projects\/p\/listings\/l1$/);
        expect(init.method).toBe('PATCH');
        expect(JSON.parse(init.body as string)).toEqual({
            updatedAt: '2026-12-01T00:00:00.000Z',
            hidden: true,
        });
    });

    it('reorders with PUT', async () => {
        const fetch = answer(200, []);
        await orderListings('p', ['b', 'a']);
        const [url, init] = call(fetch);
        expect(url).toMatch(/\/projects\/p\/listings\/order$/);
        expect(init.method).toBe('PUT');
        expect(JSON.parse(init.body as string)).toEqual({
            listingIds: ['b', 'a'],
        });
    });

    it('checks now with POST to sync, and removes with DELETE', async () => {
        let fetch = answer(200, []);
        await syncListing('p', 'l1');
        expect(call(fetch)[0]).toMatch(/\/projects\/p\/listings\/l1\/sync$/);
        expect(call(fetch)[1].method).toBe('POST');

        fetch = answer(200, []);
        await deleteListing('p', 'l1');
        expect(call(fetch)[0]).toMatch(/\/projects\/p\/listings\/l1$/);
        expect(call(fetch)[1].method).toBe('DELETE');
    });

    it("rethrows a refusal with the API's own message", async () => {
        answer(422, {
            code: 'listing_not_found',
            message: 'The platform has no such plugin.',
        });
        await expect(
            createListing('p', { platform: 'x', fields: {} }),
        ).rejects.toThrow('The platform has no such plugin.');
    });
});
