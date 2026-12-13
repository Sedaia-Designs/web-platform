import { ApiError } from '@sedaia/api';
import { describe, expect, it } from 'vitest';
import {
    releaseErrorCode,
    releaseErrorMessage,
    withReleaseMessage,
} from './error';

const refusal = new ApiError('Could not publish the release', 409, {
    code: 'not_publishable',
    message: 'Every build needs a verified file before publishing',
    builds: ['Lite'],
});

describe('releaseErrorMessage', () => {
    it("shows the release routes' own message", () => {
        expect(releaseErrorMessage(refusal)).toBe(
            'Every build needs a verified file before publishing',
        );
    });

    it("reads a guard's { error } body too", () => {
        const guard = new ApiError('Could not delete the release', 403, {
            error: 'Confirmation required',
        });
        expect(releaseErrorMessage(guard)).toBe('Confirmation required');
    });

    it('falls back to the error itself without a body', () => {
        expect(releaseErrorMessage(new ApiError('Could not load', 500))).toBe(
            'Could not load: 500',
        );
        expect(releaseErrorMessage(new Error('offline'))).toBe('offline');
    });
});

describe('withReleaseMessage', () => {
    it('wraps a refusal in an Error with its message, keeping the cause', () => {
        const wrapped = withReleaseMessage(refusal) as Error;
        expect(wrapped.message).toBe(
            'Every build needs a verified file before publishing',
        );
        expect(wrapped.cause).toBe(refusal);
    });

    it('leaves anything else as it is', () => {
        const other = new Error('offline');
        expect(withReleaseMessage(other)).toBe(other);
    });
});

describe('releaseErrorCode', () => {
    it('reads the code from the error or the error it wraps', () => {
        expect(releaseErrorCode(refusal)).toBe('not_publishable');
        expect(releaseErrorCode(withReleaseMessage(refusal))).toBe(
            'not_publishable',
        );
        expect(releaseErrorCode(new Error('offline'))).toBeUndefined();
    });
});
