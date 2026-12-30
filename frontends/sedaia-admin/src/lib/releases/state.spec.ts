import { describe, expect, it } from 'vitest';
import { release } from './fixtures';
import { isHighestOnBranch, releaseActions } from './state';

describe('releaseActions', () => {
    it('follows the state, as the render list does', () => {
        expect(releaseActions('draft', false)).toEqual([
            'edit',
            'publish',
            'delete',
        ]);
        expect(releaseActions('scheduled', false)).toEqual([
            'edit',
            'unschedule',
            'delete',
        ]);
        expect(releaseActions('published', false)).toEqual([
            'edit',
            'hide',
            'delete',
        ]);
        expect(releaseActions('hidden', false)).toEqual([
            'edit',
            'unhide',
            'delete',
        ]);
    });

    it('offers Restore only while a deleted release can still be restored', () => {
        expect(releaseActions('deleting', true)).toEqual([
            'view',
            'restore',
            'delete-now',
        ]);
        expect(releaseActions('deleting', false)).toEqual([
            'view',
            'delete-now',
        ]);
    });
});

describe('releaseActions for someone who does not manage the project', () => {
    it('offers only View, in every state', () => {
        for (const state of [
            'draft',
            'scheduled',
            'published',
            'hidden',
            'deleting',
        ] as const) {
            expect(releaseActions(state, true, false)).toEqual(['view']);
            expect(releaseActions(state, false, false)).toEqual(['view']);
        }
    });
});

describe('isHighestOnBranch', () => {
    const draft = release({
        version: '7.5.0',
        state: 'draft',
        publishDate: null,
    });

    it('is true when no live or scheduled release on the branch is higher', () => {
        const list = [
            draft,
            release({ version: '7.4.1' }),
            release({ version: '8.0.0', state: 'draft', publishDate: null }),
            release({ version: '9.0.0', state: 'deleting' }),
            release({ branchKey: 'beta', version: '8.0.0' }),
        ];
        expect(isHighestOnBranch(draft, list)).toBe(true);
    });

    it('is false when a published, hidden or scheduled one is higher', () => {
        for (const state of ['published', 'hidden', 'scheduled'] as const) {
            expect(
                isHighestOnBranch(draft, [
                    draft,
                    release({ version: '7.10.0', state }),
                ]),
            ).toBe(false);
        }
    });
});
