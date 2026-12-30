import { describe, expect, it } from 'vitest';
import { checkLabels, diffLabels, isExclusive } from './labels';

describe('checkLabels', () => {
    it('allows any set without Latest and Deprecated together on a live release', () => {
        expect(
            checkLabels(['latest', 'lts', 'recommended'], 'published'),
        ).toEqual({
            ok: true,
        });
        expect(checkLabels(['deprecated', 'lts'], 'hidden')).toEqual({
            ok: true,
        });
        expect(checkLabels(['latest'], 'scheduled')).toEqual({ ok: true });
    });

    it('refuses Latest together with Deprecated', () => {
        expect(
            checkLabels(['deprecated', 'latest'], 'published'),
        ).toMatchObject({
            ok: false,
            reason: 'latest_deprecated',
        });
    });

    it('refuses any label on a draft', () => {
        for (const label of [
            'latest',
            'recommended',
            'lts',
            'deprecated',
        ] as const) {
            expect(checkLabels([label], 'draft')).toMatchObject({
                ok: false,
                reason: 'draft',
            });
        }
    });

    it('refuses labels on a release scheduled for deletion', () => {
        expect(checkLabels(['lts'], 'deleting')).toMatchObject({
            ok: false,
            reason: 'deleting',
        });
    });

    it('always allows taking every label off', () => {
        expect(checkLabels([], 'draft')).toEqual({ ok: true });
        expect(checkLabels([], 'deleting')).toEqual({ ok: true });
    });
});

describe('diffLabels', () => {
    it('lists the labels added and removed, alphabetically', () => {
        expect(
            diffLabels(['latest', 'lts'], ['recommended', 'deprecated', 'lts']),
        ).toEqual({
            added: ['deprecated', 'recommended'],
            removed: ['latest'],
        });
    });

    it('finds no change for the same set', () => {
        expect(diffLabels(['lts'], ['lts'])).toEqual({
            added: [],
            removed: [],
        });
    });
});

describe('isExclusive', () => {
    it('marks Latest and Recommended exclusive', () => {
        expect(isExclusive('latest')).toBe(true);
        expect(isExclusive('recommended')).toBe(true);
        expect(isExclusive('lts')).toBe(false);
        expect(isExclusive('deprecated')).toBe(false);
    });
});
