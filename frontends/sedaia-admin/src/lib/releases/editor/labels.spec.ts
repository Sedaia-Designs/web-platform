import { describe, expect, it } from 'vitest';
import { release } from '../fixtures';
import {
    conflictingLabel,
    labelHolder,
    sameLabels,
    toggleLabel,
} from './labels';

describe('sameLabels', () => {
    it('ignores order', () => {
        expect(sameLabels(['lts', 'latest'], ['latest', 'lts'])).toBe(true);
        expect(sameLabels(['lts'], ['lts', 'latest'])).toBe(false);
        expect(sameLabels([], [])).toBe(true);
    });
});

describe('toggleLabel', () => {
    it("turns a label on or off, keeping the chips' order", () => {
        expect(toggleLabel(['deprecated'], 'latest', true)).toEqual([
            'latest',
            'deprecated',
        ]);
        expect(toggleLabel(['latest', 'lts'], 'latest', false)).toEqual([
            'lts',
        ]);
    });
});

describe('conflictingLabel', () => {
    it('names the label that keeps Latest and Deprecated apart', () => {
        expect(conflictingLabel(['deprecated'], 'latest')).toBe('deprecated');
        expect(conflictingLabel(['latest'], 'deprecated')).toBe('latest');
        expect(conflictingLabel(['latest'], 'lts')).toBeUndefined();
        expect(conflictingLabel([], 'latest')).toBeUndefined();
    });
});

describe('labelHolder', () => {
    const self = release({ version: '7.4.1' });
    const latestR = release({ version: '7.4.0', labels: ['latest'] });
    const latestB = release({
        branchKey: 'beta',
        version: '7.5.0',
        labels: ['latest', 'recommended'],
    });
    const all = [self, latestR, latestB];

    it('finds Latest on the same branch only', () => {
        expect(labelHolder('latest', self, all)).toBe(latestR);
        expect(labelHolder('latest', self, [self, latestB])).toBeUndefined();
    });

    it('finds Recommended across the project', () => {
        expect(labelHolder('recommended', self, all)).toBe(latestB);
    });

    it('is none for labels that are not exclusive, or held by the release itself', () => {
        expect(
            labelHolder('lts', self, [release({ labels: ['lts'] })]),
        ).toBeUndefined();
        const holder = release({ labels: ['latest'] });
        expect(labelHolder('latest', holder, [holder])).toBeUndefined();
    });
});
