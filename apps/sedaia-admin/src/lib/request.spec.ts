import { describe, expect, it } from 'vitest';
import { requestError } from './request';

function fakeRequest(error: unknown) {
    return { error: () => error };
}

describe('requestError', () => {
    it('is undefined while the request has no error', () => {
        expect(requestError(fakeRequest(undefined))()).toBeUndefined();
    });

    it("formats an error with the API's errorMessage by default", () => {
        expect(requestError(fakeRequest(new Error('Boom')))()).toBe('Boom');
    });

    it('formats an error with the given format', () => {
        const format = (cause: unknown) => `Formatted: ${String(cause)}`;
        expect(requestError(fakeRequest('nope'), format)()).toBe(
            'Formatted: nope',
        );
    });

    it('follows the request as its error changes', () => {
        let error: unknown;
        const message = requestError({ error: () => error }, String);
        expect(message()).toBeUndefined();
        error = 'first';
        expect(message()).toBe('first');
        error = undefined;
        expect(message()).toBeUndefined();
    });
});
