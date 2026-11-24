import { describe, expect, it } from 'vitest';
import { returnPath, safeRedirect } from './redirect';

describe('safeRedirect', () => {
    it('accepts a path on this site, with its query and hash', () => {
        expect(safeRedirect('/dashboard')).toBe('/dashboard');
        expect(safeRedirect('/dashboard/renders?page=2#top')).toBe(
            '/dashboard/renders?page=2#top',
        );
        expect(safeRedirect('/')).toBe('/');
    });

    it('refuses a missing or non-string value', () => {
        expect(safeRedirect(undefined)).toBeUndefined();
        expect(safeRedirect(null)).toBeUndefined();
        expect(safeRedirect(['/dashboard'])).toBeUndefined();
        expect(safeRedirect('')).toBeUndefined();
    });

    it('refuses absolute and relative URLs', () => {
        expect(safeRedirect('https://evil.example')).toBeUndefined();
        expect(safeRedirect('javascript:alert(1)')).toBeUndefined();
        expect(safeRedirect('dashboard')).toBeUndefined();
    });

    it('refuses protocol-relative paths', () => {
        expect(safeRedirect('//evil.example')).toBeUndefined();
        expect(safeRedirect('/\\evil.example')).toBeUndefined();
    });

    it('refuses control characters the URL parser would strip', () => {
        expect(safeRedirect('/\t/evil.example')).toBeUndefined();
        expect(safeRedirect('/\n/evil.example')).toBeUndefined();
    });
});

describe('returnPath', () => {
    it('keeps the path and query, which safeRedirect accepts', () => {
        const path = returnPath({
            pathname: '/dashboard/renders',
            search: '?page=2',
        });
        expect(path).toBe('/dashboard/renders?page=2');
        expect(safeRedirect(path)).toBe(path);
    });
});
