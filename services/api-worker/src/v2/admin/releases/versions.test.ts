import { describe, expect, it } from 'vitest';
import { displayMajor, displayVersion, normalizeVersion } from './versions';

describe('normalizeVersion', () => {
    it.each([
        '7.4.1',
        '0.0.0',
        '10.20.30',
        '1.0.0-beta.3',
        '1.0.0-rc-1',
        '2.0.0-0.3.7',
    ])('keeps %s as it is', (version) => {
        expect(normalizeVersion(version, 'R')).toEqual({ ok: true, version });
    });

    it("drops the branch's own prefix", () => {
        expect(normalizeVersion('R7.4.1', 'R')).toEqual({
            ok: true,
            version: '7.4.1',
        });
        expect(normalizeVersion('B1.0.0-beta.3', 'B')).toEqual({
            ok: true,
            version: '1.0.0-beta.3',
        });
    });

    it("refuses another branch's prefix rather than dropping it", () => {
        const result = normalizeVersion('B7.4.1', 'R');
        expect(result.ok).toBe(false);
        expect(!result.ok && result.message).toContain('start with R');
    });

    it.each(['r7.4.1', 'v7.4.1'])(
        'refuses a lowercase prefix: %s',
        (version) => {
            expect(normalizeVersion(version, 'R').ok).toBe(false);
        },
    );

    it.each([
        '7.4',
        '7',
        '7.4.1.2',
        '07.4.1',
        '7.04.1',
        '7.4.01',
        '7.4.1-',
        '1.0.0-beta..1',
        '1.0.0-beta.',
        '1.0.0+build.5',
        '1.0.0-beta_1',
        'RR7.4.1',
        'R',
        ' 7.4.1',
        '7.4.1 ',
    ])('refuses %j', (version) => {
        expect(normalizeVersion(version, 'R').ok).toBe(false);
    });
});

describe('displayVersion and displayMajor', () => {
    it('join the prefix to the version and its major', () => {
        expect(displayVersion('R', '7.4.1')).toBe('R7.4.1');
        expect(displayMajor('R', '7.4.1')).toBe('R7');
        expect(displayMajor('B', '12.0.0-beta.1')).toBe('B12');
    });
});
