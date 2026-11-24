import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    startAuthentication,
    type AuthenticationResponseJSON,
} from '@simplewebauthn/browser';
import { postElevate } from './elevate';
import { StepUpError } from './error';

function stubFetch(...responses: Response[]) {
    const fetchMock = vi.fn();
    for (const response of responses) fetchMock.mockResolvedValueOnce(response);
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
}

afterEach(() => {
    vi.unstubAllGlobals();
});

vi.mock('@simplewebauthn/browser', () => ({
    startAuthentication: vi.fn(),
}));

describe('postElevate', () => {
    const options = { challenge: 'abc', allowCredentials: [] };
    const credential = { id: 'cred-1', response: {} };
    const elevated = { elevatedUntil: '2026-11-24T12:05:00.000Z' };

    afterEach(() => {
        vi.mocked(startAuthentication).mockReset();
    });

    function promptAnswers() {
        vi.mocked(startAuthentication).mockResolvedValue(
            credential as unknown as AuthenticationResponseJSON,
        );
    }

    it('fetches options, runs the prompt and posts the credential', async () => {
        const fetchMock = stubFetch(
            Response.json(options),
            Response.json(elevated),
        );
        promptAnswers();

        await expect(postElevate()).resolves.toEqual(elevated);
        expect(fetchMock).toHaveBeenNthCalledWith(
            1,
            '/v2/admin/auth/elevate/options',
            { method: 'POST', cache: 'no-store' },
        );
        expect(startAuthentication).toHaveBeenCalledWith({
            optionsJSON: options,
        });
        expect(fetchMock).toHaveBeenNthCalledWith(
            2,
            '/v2/admin/auth/elevate/verify',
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

        const error = await postElevate().catch((e: unknown) => e);
        expect(error).toBeInstanceOf(StepUpError);
        expect((error as StepUpError).message).toBe(
            'The security key check could not start. It needs a registered security key.',
        );
        expect((error as StepUpError).status).toBe(401);
        expect(startAuthentication).not.toHaveBeenCalled();
    });

    it.each([
        [413, 'That request was too large.'],
        [429, 'Too many attempts. Wait a minute, then try again.'],
        [500, 'Could not check your security key: 500'],
    ])('explains a %i from the options step', async (status, message) => {
        stubFetch(new Response('{}', { status }));
        await expect(postElevate()).rejects.toThrow(message);
    });

    it('explains a cancelled prompt without calling verify', async () => {
        const fetchMock = stubFetch(Response.json(options));
        const cancelled = new Error('cancelled');
        cancelled.name = 'NotAllowedError';
        vi.mocked(startAuthentication).mockRejectedValue(cancelled);

        const error = await postElevate().catch((e: unknown) => e);
        expect(error).toBeInstanceOf(StepUpError);
        expect((error as StepUpError).message).toBe(
            'The passkey prompt was cancelled or timed out.',
        );
        expect((error as StepUpError).status).toBe(0);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('throws a StepUpError when verify is refused', async () => {
        stubFetch(Response.json(options), new Response('{}', { status: 401 }));
        promptAnswers();

        const error = await postElevate().catch((e: unknown) => e);
        expect(error).toBeInstanceOf(StepUpError);
        expect((error as StepUpError).message).toBe(
            'Your security key could not be verified. Try again.',
        );
        expect((error as StepUpError).status).toBe(401);
    });
});
