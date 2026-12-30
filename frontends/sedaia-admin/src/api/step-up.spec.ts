import { describe, expect, it } from 'vitest';
import { ApiError } from '@sedaia/api';
import { stepUpNeeded } from './step-up';

describe('stepUpNeeded', () => {
    it('reads a missing password confirmation', () => {
        expect(
            stepUpNeeded(
                new ApiError('Failed', 403, { error: 'Confirmation required' }),
            ),
        ).toBe('confirmation');
    });

    it('reads a missing elevation', () => {
        expect(
            stepUpNeeded(
                new ApiError('Failed', 403, { error: 'Elevation required' }),
            ),
        ).toBe('elevation');
    });

    it('answers null to a role check, which no step-up fixes', () => {
        expect(
            stepUpNeeded(new ApiError('Failed', 403, { error: 'Forbidden' })),
        ).toBeNull();
    });

    it('answers null to a guard message with another status', () => {
        expect(
            stepUpNeeded(
                new ApiError('Failed', 401, { error: 'Elevation required' }),
            ),
        ).toBeNull();
    });

    it.each([
        ['no body', undefined],
        ['a non-object body', 'Elevation required'],
        ['a body without an error', {}],
        ['a non-string error', { error: 403 }],
        ['an inherited key', { error: 'toString' }],
    ])('answers null to a 403 with %s', (_, body) => {
        expect(stepUpNeeded(new ApiError('Failed', 403, body))).toBeNull();
    });

    it('answers null to anything other than an ApiError', () => {
        expect(stepUpNeeded(new Error('Elevation required'))).toBeNull();
        expect(stepUpNeeded(undefined)).toBeNull();
    });
});
