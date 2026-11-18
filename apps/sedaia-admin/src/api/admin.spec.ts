import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchAdminStatus } from './admin';

function stubFetch(response: Response) {
    const fetchMock = vi.fn().mockResolvedValue(response);
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('fetchAdminStatus', () => {
    it('requests the admin auth route without caching', async () => {
        const fetchMock = stubFetch(new Response('Not Implemented'));
        await fetchAdminStatus();
        expect(fetchMock).toHaveBeenCalledWith('/v2/admin/login', {
            cache: 'no-store',
        });
    });

    it('wraps a plain-text body in a message', async () => {
        stubFetch(
            new Response('Not Implemented', {
                headers: { 'Content-Type': 'text/plain; charset=UTF-8' },
            }),
        );
        await expect(fetchAdminStatus()).resolves.toEqual({
            message: 'Not Implemented',
        });
    });

    it('returns a JSON body as-is', async () => {
        stubFetch(
            new Response(JSON.stringify({ message: 'ok' }), {
                headers: { 'Content-Type': 'application/json' },
            }),
        );
        await expect(fetchAdminStatus()).resolves.toEqual({ message: 'ok' });
    });

    it('throws with the status on an error response', async () => {
        stubFetch(new Response('Forbidden', { status: 403 }));
        await expect(fetchAdminStatus()).rejects.toThrow(
            'Could not reach the admin API: 403',
        );
    });
});
