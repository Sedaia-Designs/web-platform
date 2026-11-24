import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    startAuthentication,
    type AuthenticationResponseJSON,
} from '@simplewebauthn/browser';
import { LoginError } from './error';
import { postPasskeyLogin } from './passkey';

function stubFetch(response: Response) {
    const fetchMock = vi.fn().mockResolvedValue(response);
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
}

afterEach(() => {
    vi.unstubAllGlobals();
});

vi.mock('@simplewebauthn/browser', () => ({
    startAuthentication: vi.fn(),
}));

describe('postPasskeyLogin', () => {
    const options = { challenge: 'abc', allowCredentials: [] };
    const credential = { id: 'cred-1', response: {} };
    const session = {
        username: 'sakura',
        displayName: 'Sakura',
        role: 'root',
        idleExpiresAt: '2026-11-18T12:15:00.000Z',
        absoluteExpiresAt: '2026-11-18T16:00:00.000Z',
    };

    afterEach(() => {
        vi.mocked(startAuthentication).mockReset();
    });

    it('fetches options, runs the prompt and posts the credential', async () => {
        const fetchMock = vi
            .fn()
            .mockResolvedValueOnce(Response.json(options))
            .mockResolvedValueOnce(Response.json(session));
        vi.stubGlobal('fetch', fetchMock);
        vi.mocked(startAuthentication).mockResolvedValue(
            credential as unknown as AuthenticationResponseJSON,
        );

        await expect(postPasskeyLogin()).resolves.toEqual(session);
        expect(fetchMock).toHaveBeenNthCalledWith(
            1,
            '/v2/admin/login/passkey/options',
            { method: 'POST', cache: 'no-store' },
        );
        expect(startAuthentication).toHaveBeenCalledWith({
            optionsJSON: options,
        });
        expect(fetchMock).toHaveBeenNthCalledWith(
            2,
            '/v2/admin/login/passkey/verify',
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ credential }),
                cache: 'no-store',
            },
        );
    });

    it('stops before the prompt when the options are refused', async () => {
        stubFetch(new Response('{}', { status: 401 }));
        await expect(postPasskeyLogin()).rejects.toThrow(
            'Passkey sign-in failed. Start over and sign in again.',
        );
        expect(startAuthentication).not.toHaveBeenCalled();
    });

    it('explains a cancelled prompt without calling verify', async () => {
        const fetchMock = stubFetch(Response.json(options));
        const cancelled = new Error('cancelled');
        cancelled.name = 'NotAllowedError';
        vi.mocked(startAuthentication).mockRejectedValue(cancelled);

        await expect(postPasskeyLogin()).rejects.toThrow(
            'The passkey prompt was cancelled or timed out.',
        );
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('throws a LoginError when verify is refused', async () => {
        vi.stubGlobal(
            'fetch',
            vi
                .fn()
                .mockResolvedValueOnce(Response.json(options))
                .mockResolvedValueOnce(new Response('{}', { status: 401 })),
        );
        vi.mocked(startAuthentication).mockResolvedValue(
            credential as unknown as AuthenticationResponseJSON,
        );

        const error = await postPasskeyLogin().catch((e: unknown) => e);
        expect(error).toBeInstanceOf(LoginError);
        expect((error as LoginError).status).toBe(401);
    });
});
