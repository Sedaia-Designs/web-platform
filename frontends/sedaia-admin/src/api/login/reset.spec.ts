import { afterEach, describe, expect, it, vi } from 'vitest';
import { LoginError } from './error';
import { postPasswordReset } from './reset';

function stubFetch(response: Response) {
    const fetchMock = vi.fn().mockResolvedValue(response);
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('postPasswordReset', () => {
    it('posts the new password and answers the next step', async () => {
        const fetchMock = stubFetch(Response.json({ next: 'enroll-passkey' }));

        await expect(postPasswordReset('a new password')).resolves.toEqual({
            next: 'enroll-passkey',
        });
        expect(fetchMock).toHaveBeenCalledWith(
            '/v2/admin/login/password/reset',
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ newPassword: 'a new password' }),
                cache: 'no-store',
            },
        );
    });

    it("shows the API's reason for refusing the new password", async () => {
        stubFetch(
            Response.json(
                { error: 'Choose a different password' },
                { status: 400 },
            ),
        );

        const error = await postPasswordReset('temporary1').catch(
            (e: unknown) => e,
        );
        expect(error).toBeInstanceOf(LoginError);
        expect((error as LoginError).message).toBe(
            'Choose a different password',
        );
        expect((error as LoginError).status).toBe(400);
    });

    it('falls back to a generic message for a 400 without a body', async () => {
        stubFetch(new Response('not json', { status: 400 }));
        await expect(postPasswordReset('x')).rejects.toThrow(
            'That password cannot be used.',
        );
    });

    it('asks to start over on the generic 401', async () => {
        stubFetch(Response.json({ error: 'Invalid attempt' }, { status: 401 }));
        await expect(postPasswordReset('a new password')).rejects.toThrow(
            'Password reset failed. Start over and sign in again.',
        );
    });

    it('passes on the expired temporary password message', async () => {
        stubFetch(
            Response.json(
                { error: 'Password expired, please contact the Administrator' },
                { status: 401 },
            ),
        );
        await expect(postPasswordReset('a new password')).rejects.toThrow(
            'Password expired, please contact the Administrator',
        );
    });

    it('explains the rate limit', async () => {
        stubFetch(new Response('{}', { status: 429 }));
        await expect(postPasswordReset('a new password')).rejects.toThrow(
            'Too many sign-in attempts. Wait a minute, then try again.',
        );
    });
});
