import { ApiError } from '@sedaia/api';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    disableUser,
    enableUser,
    inviteUser,
    listUsers,
    resendInvite,
    revokeInvite,
    usersErrorMessage,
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

describe('users calls', () => {
    it('lists the accounts with GET', async () => {
        const fetch = answer(200, [{ id: 'u1' }]);
        await expect(listUsers()).resolves.toEqual([{ id: 'u1' }]);
        const [url, init] = call(fetch);
        expect(url).toBe('/v2/admin/users');
        expect(init.method ?? 'GET').toBe('GET');
    });

    it('invites with POST and the body as JSON', async () => {
        const fetch = answer(201, { id: 'u1', emailSent: false });
        const invite = {
            username: 'mika',
            displayName: 'Mika',
            email: 'mika@example.test',
            role: 'user' as const,
        };
        await expect(inviteUser(invite)).resolves.toEqual({
            id: 'u1',
            emailSent: false,
        });
        const [url, init] = call(fetch);
        expect(url).toBe('/v2/admin/users');
        expect(init.method).toBe('POST');
        expect(JSON.parse(init.body as string)).toEqual(invite);
    });

    it.each([
        ['resend', resendInvite, 'POST', '/v2/admin/users/a%2Fb/invite', 201],
        ['revoke', revokeInvite, 'DELETE', '/v2/admin/users/a%2Fb/invite', 204],
        ['disable', disableUser, 'POST', '/v2/admin/users/a%2Fb/disable', 204],
        ['enable', enableUser, 'POST', '/v2/admin/users/a%2Fb/enable', 204],
    ])('sends %s to the account', async (_, send, method, path, status) => {
        const fetch = answer(status, status === 204 ? undefined : {});
        await send('a/b');
        const [url, init] = call(fetch);
        expect(url).toBe(path);
        expect(init.method).toBe(method);
        expect(init.body).toBeUndefined();
    });

    it('leaves a step-up refusal as the ApiError, so a step-up wrapper can read it', async () => {
        answer(403, { error: 'Elevation required' });
        const failure = await disableUser('u1').catch(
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
            { error: 'That email is already taken' },
            'That email is already taken.',
        ],
        [403, { error: 'Forbidden' }, "You aren't allowed to do that."],
        [
            429,
            { error: 'x' },
            'Too many attempts. Wait a minute, then try again.',
        ],
        [500, undefined, 'Could not revoke the invite: 500'],
    ])('words a %i refusal', (status, body, message) => {
        expect(
            usersErrorMessage(
                new ApiError('Could not revoke the invite', status, body),
            ),
        ).toBe(message);
    });
});
