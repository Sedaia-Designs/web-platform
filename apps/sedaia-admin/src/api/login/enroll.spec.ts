import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    startRegistration,
    type RegistrationResponseJSON,
} from '@simplewebauthn/browser';
import { LoginError } from './error';
import { postEnrollPasskey } from './enroll';

function stubFetch(response: Response) {
    const fetchMock = vi.fn().mockResolvedValue(response);
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
}

afterEach(() => {
    vi.unstubAllGlobals();
});

vi.mock('@simplewebauthn/browser', () => ({
    startRegistration: vi.fn(),
}));

describe('postEnrollPasskey', () => {
    const options = {
        challenge: 'abc',
        rp: { name: 'Sedaia Designs' },
        user: { id: 'u1', name: 'sakura', displayName: 'Sakura' },
        pubKeyCredParams: [],
    };
    const credential = { id: 'cred-1', response: {} };
    const session = {
        username: 'sakura',
        displayName: 'Sakura',
        role: 'root',
        idleExpiresAt: '2026-11-18T12:15:00.000Z',
        absoluteExpiresAt: '2026-11-18T16:00:00.000Z',
    };

    afterEach(() => {
        vi.mocked(startRegistration).mockReset();
    });

    it('fetches options, runs the prompt and posts the credential', async () => {
        const fetchMock = vi
            .fn()
            .mockResolvedValueOnce(Response.json(options))
            .mockResolvedValueOnce(Response.json(session));
        vi.stubGlobal('fetch', fetchMock);
        vi.mocked(startRegistration).mockResolvedValue(
            credential as unknown as RegistrationResponseJSON,
        );

        await expect(postEnrollPasskey()).resolves.toEqual(session);
        expect(fetchMock).toHaveBeenNthCalledWith(
            1,
            '/v2/admin/login/enroll/options',
            { method: 'POST', cache: 'no-store' },
        );
        expect(startRegistration).toHaveBeenCalledWith({
            optionsJSON: options,
        });
        expect(fetchMock).toHaveBeenNthCalledWith(
            2,
            '/v2/admin/login/enroll/verify',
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
        await expect(postEnrollPasskey()).rejects.toThrow(
            'Passkey registration failed. Start over and sign in again.',
        );
        expect(startRegistration).not.toHaveBeenCalled();
    });

    it('explains a cancelled prompt without calling verify', async () => {
        const fetchMock = stubFetch(Response.json(options));
        const cancelled = new Error('cancelled');
        cancelled.name = 'NotAllowedError';
        vi.mocked(startRegistration).mockRejectedValue(cancelled);

        await expect(postEnrollPasskey()).rejects.toThrow(
            'The passkey prompt was cancelled or timed out.',
        );
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('explains an authenticator that is already registered', async () => {
        stubFetch(Response.json(options));
        const duplicate = new Error('duplicate');
        duplicate.name = 'InvalidStateError';
        vi.mocked(startRegistration).mockRejectedValue(duplicate);

        await expect(postEnrollPasskey()).rejects.toThrow(
            'This passkey is already registered.',
        );
    });

    it('throws a LoginError when verify is refused', async () => {
        vi.stubGlobal(
            'fetch',
            vi
                .fn()
                .mockResolvedValueOnce(Response.json(options))
                .mockResolvedValueOnce(new Response('{}', { status: 401 })),
        );
        vi.mocked(startRegistration).mockResolvedValue(
            credential as unknown as RegistrationResponseJSON,
        );

        const error = await postEnrollPasskey().catch((e: unknown) => e);
        expect(error).toBeInstanceOf(LoginError);
        expect((error as LoginError).status).toBe(401);
    });

    it('asks for a security key when a synced passkey is refused', async () => {
        vi.stubGlobal(
            'fetch',
            vi
                .fn()
                .mockResolvedValueOnce(Response.json(options))
                .mockResolvedValueOnce(new Response('{}', { status: 409 })),
        );
        vi.mocked(startRegistration).mockResolvedValue(
            credential as unknown as RegistrationResponseJSON,
        );

        await expect(postEnrollPasskey()).rejects.toThrow(
            /needs a security key, such as a YubiKey/,
        );
    });
});
