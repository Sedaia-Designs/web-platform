import { ApiError } from '@sedaia/api';
import { describe, expect, it } from 'vitest';
import {
    releaseErrorCode,
    releaseErrorDetails,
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

describe('releaseErrorDetails', () => {
    it('lists the builds without a verified file', () => {
        expect(releaseErrorDetails(refusal)).toEqual([
            'No verified file: Lite',
        ]);
        expect(releaseErrorDetails(withReleaseMessage(refusal))).toEqual([
            'No verified file: Lite',
        ]);
    });

    it('lists the CDN paths already taken', () => {
        const taken = new ApiError('Could not publish the build', 409, {
            code: 'object_exists',
            message: 'A file is already there',
            paths: ['blender/sacr/beta/B7/7.5.0/SACR.B7.5.0_RC4.blend'],
        });
        expect(releaseErrorDetails(taken)).toEqual([
            'Already on the CDN: blender/sacr/beta/B7/7.5.0/SACR.B7.5.0_RC4.blend',
        ]);
    });

    it('names the build whose file changed after verification', () => {
        const changed = new ApiError('Could not publish the release', 409, {
            code: 'file_changed',
            message: 'The file changed',
            builds: ['Pack'],
        });
        expect(releaseErrorDetails(changed)).toEqual([
            'Changed since it was verified: Pack',
        ]);
    });

    it('shows both hashes of a mismatch', () => {
        const mismatch = new ApiError('Could not verify the upload', 422, {
            code: 'hash_mismatch',
            message: 'The hash differs',
            expected: 'a'.repeat(64),
            actual: 'b'.repeat(64),
        });
        expect(releaseErrorDetails(mismatch)).toEqual([
            `Declared: ${'a'.repeat(64)}`,
            `Stored: ${'b'.repeat(64)}`,
        ]);
    });

    it('has nothing for other errors', () => {
        expect(releaseErrorDetails(new Error('offline'))).toEqual([]);
        expect(
            releaseErrorDetails(
                new ApiError('x', 409, { code: 'stale_row', message: 'm' }),
            ),
        ).toEqual([]);
    });
});
