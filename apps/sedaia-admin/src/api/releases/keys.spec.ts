import { ApiError } from '@sedaia/api';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createKey, getKeySetup, listKeys, revokeKey } from './keys';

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

describe('CI key calls', () => {
    it('lists the keys with GET under the project', async () => {
        const fetch = answer(200, [{ id: 'k' }]);
        await expect(listKeys('my project')).resolves.toEqual([{ id: 'k' }]);
        const [url, init] = call(fetch);
        expect(url).toMatch(/\/releases\/projects\/my%20project\/keys$/);
        expect(init.method ?? 'GET').toBe('GET');
    });

    it('creates a key with POST and the body as JSON', async () => {
        const fetch = answer(201, { token: 't' });
        const body = {
            name: 'CI',
            scope: 'draft' as const,
            branches: ['beta'],
            expiresInDays: 30,
        };
        await expect(createKey('p', body)).resolves.toEqual({ token: 't' });
        const [url, init] = call(fetch);
        expect(url).toMatch(/\/projects\/p\/keys$/);
        expect(init.method).toBe('POST');
        expect(JSON.parse(init.body as string)).toEqual(body);
    });

    it('reads the setup under the key id', async () => {
        const fetch = answer(200, { secret: { name: 'SEDAIA_API_KEY' } });
        await getKeySetup('p', 'k1');
        expect(call(fetch)[0]).toMatch(/\/projects\/p\/keys\/k1\/setup$/);
    });

    it('revokes with a bodiless POST to revoke', async () => {
        const fetch = answer(200, { id: 'k1' });
        await revokeKey('p', 'k1');
        const [url, init] = call(fetch);
        expect(url).toMatch(/\/projects\/p\/keys\/k1\/revoke$/);
        expect(init.method).toBe('POST');
        expect(init.body).toBeUndefined();
    });

    it('leaves a step-up refusal as the ApiError, so a step-up wrapper can read it', async () => {
        answer(403, { error: 'Elevation required' });
        const failure = await revokeKey('p', 'k1').catch(
            (error: unknown) => error,
        );
        expect(failure).toBeInstanceOf(ApiError);
        expect((failure as ApiError).body).toEqual({
            error: 'Elevation required',
        });
    });

    it('leaves a name clash as the ApiError too', async () => {
        answer(409, { code: 'name_taken', message: 'Name taken' });
        const failure = await createKey('p', {
            name: 'CI',
            scope: 'draft',
        }).catch((error: unknown) => error);
        expect(failure).toBeInstanceOf(ApiError);
        expect((failure as ApiError).status).toBe(409);
    });
});
