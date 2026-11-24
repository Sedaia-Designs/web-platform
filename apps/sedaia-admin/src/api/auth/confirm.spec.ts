import { afterEach, describe, expect, it, vi } from 'vitest';
import { postConfirmPassword } from './confirm';
import { StepUpError } from './error';

function stubFetch(response: Response) {
    const fetchMock = vi.fn().mockResolvedValue(response);
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('postConfirmPassword', () => {
    it('posts the password and resolves on 204', async () => {
        const fetchMock = stubFetch(new Response(null, { status: 204 }));

        await expect(postConfirmPassword('hunter2')).resolves.toBeUndefined();
        expect(fetchMock).toHaveBeenCalledWith('/v2/admin/auth/check', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ password: 'hunter2' }),
            cache: 'no-store',
        });
    });

    it.each([
        [401, { error: 'Invalid attempt' }, 'That password was not accepted.'],
        [
            401,
            { error: 'Password expired, please contact the Administrator' },
            'Password expired, please contact the Administrator',
        ],
        [401, 'not json', 'That password was not accepted.'],
        [413, { error: 'Request too large' }, 'That password is too long.'],
        [429, {}, 'Too many attempts. Wait a minute, then try again.'],
        [500, {}, 'Could not confirm the password: 500'],
    ])('explains a %i (%j)', async (status, body, message) => {
        stubFetch(
            new Response(
                typeof body === 'string' ? body : JSON.stringify(body),
                {
                    status,
                },
            ),
        );

        const error = await postConfirmPassword('x').catch((e: unknown) => e);
        expect(error).toBeInstanceOf(StepUpError);
        expect((error as StepUpError).message).toBe(message);
        expect((error as StepUpError).status).toBe(status);
    });
});
