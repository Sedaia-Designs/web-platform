// Specs for the timing helpers.
import { describe, expect, it } from 'vitest';
import { bytesEqual } from './timing';

describe('bytesEqual', () => {
    it('is true for equal bytes', () => {
        expect(
            bytesEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 3])),
        ).toBe(true);
        expect(bytesEqual(new Uint8Array(), new Uint8Array())).toBe(true);
    });

    it('is false when any byte differs', () => {
        expect(
            bytesEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 4])),
        ).toBe(false);
        expect(
            bytesEqual(new Uint8Array([9, 2, 3]), new Uint8Array([1, 2, 3])),
        ).toBe(false);
    });

    it('is false, without throwing, when the lengths differ', () => {
        expect(
            bytesEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2, 3])),
        ).toBe(false);
        expect(
            bytesEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2])),
        ).toBe(false);
    });
});
