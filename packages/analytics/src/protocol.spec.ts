import { describe, expect, it } from 'vitest';
import {
    MAX_LABEL_LENGTH,
    MAX_PATH_LENGTH,
    normalizeEvent,
    normalizePath,
} from './protocol.js';

describe('normalizePath', () => {
    it('drops the query string and fragment', () => {
        expect(normalizePath('/downloads?ref=mail#top')).toBe('/downloads');
        expect(normalizePath('/a#b?c')).toBe('/a');
    });

    it('refuses values that are not paths', () => {
        expect(normalizePath('https://example.com/x')).toBeUndefined();
        expect(normalizePath('downloads')).toBeUndefined();
        expect(normalizePath('?q=1')).toBeUndefined();
        expect(normalizePath(undefined)).toBeUndefined();
    });

    it('trims long paths', () => {
        expect(normalizePath(`/${'a'.repeat(400)}`)).toHaveLength(
            MAX_PATH_LENGTH,
        );
    });
});

describe('normalizeEvent', () => {
    it('keeps a valid event and drops empty fields', () => {
        expect(
            normalizeEvent({
                name: 'release.download',
                path: '/sacr?x=1',
                label: '  sacr@1.4.0 ',
                value: 2,
            }),
        ).toEqual({
            name: 'release.download',
            path: '/sacr',
            label: 'sacr@1.4.0',
            value: 2,
        });
        expect(normalizeEvent({ name: 'click', label: '   ' })).toEqual({
            name: 'click',
        });
    });

    it.each(['', 'Download', '1st', 'has space', 'a'.repeat(49), 'é'])(
        'refuses the name %j',
        (name) => {
            expect(normalizeEvent({ name })).toBeNull();
        },
    );

    it('refuses a long label and a value that is not finite', () => {
        expect(
            normalizeEvent({
                name: 'x',
                label: 'a'.repeat(MAX_LABEL_LENGTH + 1),
            }),
        ).toBeNull();
        expect(normalizeEvent({ name: 'x', value: Number.NaN })).toBeNull();
        expect(normalizeEvent({ name: 'x', value: Infinity })).toBeNull();
        expect(
            normalizeEvent({ name: 'x', value: '3' as unknown as number }),
        ).toBeNull();
    });
});
