import { afterEach, describe, expect, it, vi } from 'vitest';
import { LoginError } from './error';
import { postInviteAccept } from './invite';

function stubFetch(response: Response) {
    const fetchMock = vi.fn().mockResolvedValue(response);
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('postInviteAccept', () => {
    it('posts the token and answers the next step', async () => {
        const fetchMock = stubFetch(
            Response.json({ next: 'password-reset', username: 'mika' }),
        );

        await expect(postInviteAccept('the-token')).resolves.toEqual({
            next: 'password-reset',
            username: 'mika',
        });
        expect(fetchMock).toHaveBeenCalledWith('/v2/admin/login/invite', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: 'the-token' }),
            cache: 'no-store',
        });
    });

    it.each([
        [
            401,
            'This invite link is invalid or has expired. Ask the person who invited you to send a new one.',
        ],
        [413, 'That request was too large.'],
        [429, 'Too many sign-in attempts. Wait a minute, then try again.'],
        [500, 'Could not set up your account: 500'],
    ])('explains a %i', async (status, message) => {
        stubFetch(Response.json({ error: 'Invalid attempt' }, { status }));

        const error = await postInviteAccept('the-token').catch(
            (e: unknown) => e,
        );
        expect(error).toBeInstanceOf(LoginError);
        expect(error).toMatchObject({ message, status });
    });
});
