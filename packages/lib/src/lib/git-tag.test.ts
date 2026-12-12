import { describe, expect, test } from 'vitest';
import { gitTag } from './git-tag.js';

const values = { version: '5.1.0', prefix: 'B', branch: 'stable' };

describe('gitTag', () => {
    test('uses the default format', () => {
        expect(gitTag('v{version}', values)).toBe('v5.1.0');
    });

    test('replaces every placeholder', () => {
        expect(gitTag('{branch}/{prefix}{version}', values)).toBe(
            'stable/B5.1.0',
        );
    });

    test('replaces repeated placeholders', () => {
        expect(gitTag('{version}-{version}', values)).toBe('5.1.0-5.1.0');
    });

    test('keeps prerelease versions as written', () => {
        expect(gitTag('v{version}', { ...values, version: '1.0.0-rc.1' })).toBe(
            'v1.0.0-rc.1',
        );
    });

    test('leaves unknown placeholders alone', () => {
        expect(gitTag('{project}-v{version}', values)).toBe('{project}-v5.1.0');
    });
});
