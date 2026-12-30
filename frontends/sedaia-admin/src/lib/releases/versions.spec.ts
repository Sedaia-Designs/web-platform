import { describe, expect, it } from 'vitest';
import { compareVersions } from './versions';

describe('compareVersions', () => {
    it('compares each number as a number', () => {
        expect(compareVersions('7.10.0', '7.9.0')).toBe(1);
        expect(compareVersions('6.1.0', '7.0.0')).toBe(-1);
        expect(compareVersions('7.4.1', '7.4.1')).toBe(0);
    });

    it('sorts a prerelease below its release', () => {
        expect(compareVersions('1.0.0-beta.3', '1.0.0')).toBe(-1);
        expect(compareVersions('1.0.0', '1.0.0-beta.3')).toBe(1);
        expect(compareVersions('1.0.1-beta.1', '1.0.0')).toBe(1);
    });

    it('compares numeric prerelease parts as numbers', () => {
        expect(compareVersions('1.0.0-beta.10', '1.0.0-beta.9')).toBe(1);
    });

    it('puts numeric identifiers below text and shorter sets first', () => {
        expect(compareVersions('1.0.0-1', '1.0.0-alpha')).toBe(-1);
        expect(compareVersions('1.0.0-alpha', '1.0.0-beta')).toBe(-1);
        expect(compareVersions('1.0.0-alpha', '1.0.0-alpha.1')).toBe(-1);
    });

    it('orders a list the way semver does', () => {
        const ordered = [
            '1.0.0-alpha',
            '1.0.0-alpha.1',
            '1.0.0-alpha.beta',
            '1.0.0-beta',
            '1.0.0-beta.2',
            '1.0.0-beta.11',
            '1.0.0-rc.1',
            '1.0.0',
        ];
        expect(ordered.toReversed().toSorted(compareVersions)).toEqual(ordered);
    });
});
