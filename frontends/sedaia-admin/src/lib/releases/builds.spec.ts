import { describe, expect, it } from 'vitest';
import { buildTotals, formatBytes } from './builds';
import { build } from './fixtures';

describe('buildTotals', () => {
    it('adds up verified files and counts the ones missing', () => {
        expect(
            buildTotals([
                build({ sizeBytes: 1000 }),
                build({ sizeBytes: 500 }),
                build({ sizeBytes: null, uploaded: false }),
            ]),
        ).toEqual({ count: 3, sizeBytes: 1500, missing: 1 });
    });

    it('leaves out builds scheduled for deletion', () => {
        expect(
            buildTotals([
                build({ sizeBytes: 1000 }),
                build({ sizeBytes: 500, deleteAfter: '2026-12-20T00:00:00Z' }),
            ]),
        ).toEqual({ count: 1, sizeBytes: 1000, missing: 0 });
    });

    it('is zero for a release without builds', () => {
        expect(buildTotals([])).toEqual({ count: 0, sizeBytes: 0, missing: 0 });
    });
});

describe('formatBytes', () => {
    it('picks the largest unit below 1024', () => {
        expect(formatBytes(0)).toBe('0 B');
        expect(formatBytes(512)).toBe('512 B');
        expect(formatBytes(1536)).toBe('1.5 KB');
        expect(formatBytes(1024 * 1024)).toBe('1 MB');
        expect(formatBytes(12.4 * 1024 * 1024)).toBe('12 MB');
        expect(formatBytes(3.25 * 1024 ** 3)).toBe('3.3 GB');
    });
});
