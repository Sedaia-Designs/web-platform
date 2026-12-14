import { ApiError } from '@sedaia/api';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { addManager, listManagers, removeManager } from './managers';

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

describe('manager calls', () => {
    it('lists the managers with GET under the project', async () => {
        const fetch = answer(200, [{ username: 'mika' }]);
        await expect(listManagers('p')).resolves.toEqual([
            { username: 'mika' },
        ]);
        expect(call(fetch)[0]).toMatch(/\/releases\/projects\/p\/managers$/);
    });

    it('adds with a bodiless PUT under the encoded username', async () => {
        const fetch = answer(201, { username: 'mika b' });
        await addManager('p', 'mika b');
        const [url, init] = call(fetch);
        expect(url).toMatch(/\/projects\/p\/managers\/mika%20b$/);
        expect(init.method).toBe('PUT');
        expect(init.body).toBeUndefined();
    });

    it('removes with DELETE and answers the remaining managers', async () => {
        const fetch = answer(200, []);
        await expect(removeManager('p', 'mika')).resolves.toEqual([]);
        const [url, init] = call(fetch);
        expect(url).toMatch(/\/projects\/p\/managers\/mika$/);
        expect(init.method).toBe('DELETE');
    });

    it('leaves a step-up refusal as the ApiError, so a step-up wrapper can read it', async () => {
        answer(403, { error: 'Elevation required' });
        const failure = await addManager('p', 'mika').catch(
            (error: unknown) => error,
        );
        expect(failure).toBeInstanceOf(ApiError);
        expect((failure as ApiError).body).toEqual({
            error: 'Elevation required',
        });
    });
});
