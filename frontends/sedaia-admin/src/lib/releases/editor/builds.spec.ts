import { describe, expect, it } from 'vitest';
import { fullBuild } from '../fixtures';
import {
    BUILD_FILE_MAX_BYTES,
    buildChanges,
    buildCreateBody,
    buildFileName,
    buildFileProblem,
    buildLocked,
    buildState,
    canAddBuild,
    canPublishBuild,
    canRestoreBuild,
    moveBuild,
    uploadContentType,
} from './builds';

const draft = fullBuild({
    published: false,
    publishedAt: null,
    cdnPath: null,
});

describe('buildFileName', () => {
    const values = { prefix: 'B', version: '7.5.0', build: 'RC4' };

    it('fills the template', () => {
        expect(
            buildFileName('SACR.{prefix}{version}_{build}.blend', values),
        ).toBe('SACR.B7.5.0_RC4.blend');
        expect(
            buildFileName('BlenderPythonDevelopment-{version}.zip', values),
        ).toBe('BlenderPythonDevelopment-7.5.0.zip');
    });

    it('is empty without a template, or a key the template needs', () => {
        expect(buildFileName(null, values)).toBe('');
        expect(buildFileName('{build}.zip', { ...values, build: ' ' })).toBe(
            '',
        );
    });
});

describe('uploadContentType and buildFileProblem', () => {
    it('keeps an allowed type and sends anything else as octet-stream', () => {
        expect(uploadContentType({ type: 'application/zip' })).toBe(
            'application/zip',
        );
        expect(uploadContentType({ type: '' })).toBe(
            'application/octet-stream',
        );
        expect(uploadContentType({ type: 'text/html' })).toBe(
            'application/octet-stream',
        );
    });

    it('refuses empty and oversized files', () => {
        expect(buildFileProblem({ size: 0 })).toBe('This file is empty.');
        expect(
            buildFileProblem({ size: BUILD_FILE_MAX_BYTES + 1 }),
        ).toBeDefined();
        expect(buildFileProblem({ size: 10 })).toBeUndefined();
    });
});

describe('build states and locks', () => {
    it('names the state', () => {
        expect(buildState(fullBuild())).toBe('published');
        expect(buildState(draft)).toBe('uploaded');
        expect(buildState({ ...draft, uploaded: false })).toBe('missing');
        expect(
            buildState({ ...draft, deleteAfter: '2026-12-20T00:00:00Z' }),
        ).toBe('deleting');
    });

    it('locks key, file name and file once published or scheduled', () => {
        expect(buildLocked(draft, 'draft')).toBe(false);
        expect(buildLocked(draft, 'published')).toBe(false);
        expect(buildLocked(draft, 'scheduled')).toBe(true);
        expect(buildLocked(fullBuild(), 'published')).toBe(true);
        expect(buildLocked(draft, 'deleting')).toBe(true);
    });

    it('adds builds except while scheduled or deleting', () => {
        expect(canAddBuild('draft')).toBe(true);
        expect(canAddBuild('hidden')).toBe(true);
        expect(canAddBuild('scheduled')).toBe(false);
        expect(canAddBuild('deleting')).toBe(false);
    });

    it('publishes a draft build only inside a live release', () => {
        expect(canPublishBuild(draft, 'published')).toBe(true);
        expect(canPublishBuild(draft, 'hidden')).toBe(true);
        expect(canPublishBuild(draft, 'draft')).toBe(false);
        expect(canPublishBuild(fullBuild(), 'published')).toBe(false);
    });

    it('restores until the deletion time', () => {
        const deleting = { ...draft, deleteAfter: '2026-12-20T00:00:00Z' };
        expect(
            canRestoreBuild(deleting, Date.parse('2026-12-19T00:00:00Z')),
        ).toBe(true);
        expect(
            canRestoreBuild(deleting, Date.parse('2026-12-21T00:00:00Z')),
        ).toBe(false);
        expect(canRestoreBuild(draft, 0)).toBe(false);
    });
});

describe('buildCreateBody and buildChanges', () => {
    const form = {
        buildKey: ' RC5 ',
        label: ' RC5 ',
        notes: '  ',
        fileName: 'SACR.B7.5.0_RC5.blend',
    };

    it('trims the fields and leaves a single-build key out', () => {
        expect(buildCreateBody(form, true)).toEqual({
            buildKey: 'RC5',
            label: 'RC5',
            notes: null,
            fileName: 'SACR.B7.5.0_RC5.blend',
        });
        expect(buildCreateBody(form, false)).not.toHaveProperty('buildKey');
    });

    it('sends only what changed', () => {
        const saved = { ...draft, notes: null };
        expect(
            buildChanges(
                saved,
                {
                    buildKey: saved.buildKey,
                    label: saved.label,
                    notes: '',
                    fileName: saved.fileName,
                },
                { multiBuild: true, locked: false },
            ),
        ).toEqual({});
        expect(
            buildChanges(saved, form, { multiBuild: true, locked: false }),
        ).toEqual({
            buildKey: 'RC5',
            label: 'RC5',
            fileName: 'SACR.B7.5.0_RC5.blend',
        });
    });

    it('leaves the key and file name out while locked or single-build', () => {
        expect(
            buildChanges(draft, form, { multiBuild: true, locked: true }),
        ).toEqual({ label: 'RC5' });
        expect(
            buildChanges(draft, form, { multiBuild: false, locked: false }),
        ).toEqual({ label: 'RC5', fileName: 'SACR.B7.5.0_RC5.blend' });
    });
});

describe('moveBuild', () => {
    it('swaps with the neighbour, and refuses to leave the list', () => {
        expect(moveBuild(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']);
        expect(moveBuild(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'c', 'b']);
        expect(moveBuild(['a', 'b'], 0, -1)).toBeUndefined();
        expect(moveBuild(['a', 'b'], 1, 1)).toBeUndefined();
    });
});
