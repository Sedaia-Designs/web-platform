import { describe, expect, it } from 'vitest';
import { branch, project } from '../fixtures';
import {
    branchProblem,
    branchRow,
    canManageProjects,
    freePrefix,
    moveRow,
    parsePresets,
    pathChanges,
    projectBody,
    projectChanged,
    projectForm,
    settingsPreview,
    slugify,
} from './form';

describe('canManageProjects', () => {
    it('lets root and sudoers in', () => {
        expect(canManageProjects('root')).toBe(true);
        expect(canManageProjects('sudoer')).toBe(true);
        expect(canManageProjects('user')).toBe(false);
        expect(canManageProjects(undefined)).toBe(false);
    });
});

describe('projectForm and projectBody', () => {
    it('round-trips a saved project unchanged', () => {
        const saved = project({ repositoryUrl: null, fileNameTemplate: null });
        const form = projectForm(saved);
        expect(form.repositoryUrl).toBe('');
        expect(form.branches.every((b) => b.savedKey === b.key)).toBe(true);
        expect(projectChanged(saved, form)).toBe(false);
        expect(projectBody(form)).toMatchObject({
            slug: saved.slug,
            repositoryUrl: null,
            fileNameTemplate: null,
            changelogPresets: saved.changelogPresets,
            branches: saved.branches.map(({ key, prefix, description }) => ({
                key,
                prefix,
                description,
            })),
        });
    });

    it('trims, sends empty texts as null and dedupes presets', () => {
        const form = {
            ...projectForm(),
            name: '  App ',
            targetSoftware: '  ',
            changelogPresets: 'Added\n\n Fixed \nAdded',
        };
        const body = projectBody(form);
        expect(body.name).toBe('App');
        expect(body.targetSoftware).toBeNull();
        expect(body.changelogPresets).toEqual(['Added', 'Fixed']);
        expect(body.branches).toEqual([
            { key: 'release', prefix: 'R', description: '' },
        ]);
    });

    it('notices a changed field', () => {
        const saved = project();
        expect(
            projectChanged(saved, { ...projectForm(saved), name: 'Other' }),
        ).toBe(true);
        expect(
            projectChanged(saved, {
                ...projectForm(saved),
                changelogPresets: `${saved.changelogPresets.join('\n')}\n`,
            }),
        ).toBe(false);
    });
});

describe('pathChanges', () => {
    it('names the CDN folder, version folders and kept branch prefixes', () => {
        const saved = project();
        const form = projectForm(saved);
        expect(pathChanges(saved, form)).toEqual([]);
        form.cdnPrefix = 'blender/other/';
        form.versionFolders = !saved.versionFolders;
        form.branches[1] = { ...form.branches[1]!, prefix: 'Q' };
        expect(pathChanges(saved, form)).toEqual([
            'the CDN folder',
            'version folders',
            'the beta prefix',
        ]);
    });

    it("doesn't count an added or renamed branch", () => {
        const saved = project();
        const form = projectForm(saved);
        form.branches[2] = {
            ...form.branches[2]!,
            key: 'nightly',
            prefix: 'N',
        };
        form.branches.push(
            branchRow({ key: 'lts', prefix: 'L', description: '' }),
        );
        expect(pathChanges(saved, form)).toEqual([]);
    });
});

describe('branch rows', () => {
    it('finds repeated keys and prefixes', () => {
        const rows = projectForm(project()).branches;
        const copy = { ...rows[1]!, id: 'other' };
        expect(branchProblem([...rows, copy], copy)).toBe(
            'Another branch is called beta.',
        );
        const sameLetter = branchRow({
            key: 'lts',
            prefix: 'R',
            description: '',
        });
        expect(branchProblem([...rows, sameLetter], sameLetter)).toBe(
            'Another branch uses R.',
        );
        expect(branchProblem(rows, rows[0]!)).toBeUndefined();
    });

    it('moves a row and refuses to leave the list', () => {
        expect(moveRow(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b']);
        expect(moveRow(['a', 'b'], 0, -1)).toBeUndefined();
        expect(moveRow(['a', 'b'], 1, 1)).toBeUndefined();
    });

    it('suggests the first free prefix', () => {
        expect(freePrefix(projectForm(project()).branches)).toBe('A');
        expect(
            freePrefix(
                'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
                    .split('')
                    .map((prefix) =>
                        branchRow(branch(prefix.toLowerCase(), { prefix })),
                    ),
            ),
        ).toBe('');
    });
});

describe('helpers', () => {
    it('parses presets one per line', () => {
        expect(parsePresets(' Added \n\nLite Rig\nAdded')).toEqual([
            'Added',
            'Lite Rig',
        ]);
    });

    it('slugifies a name', () => {
        expect(slugify('Sakura Character Rig')).toBe('sakura-character-rig');
        expect(slugify('  Blender Dévelopment (PyCharm)! ')).toBe(
            'blender-development-pycharm',
        );
    });

    it('previews the git tag and file name for the first branch', () => {
        const form = projectForm(project());
        expect(settingsPreview(form)).toEqual({
            gitTag: 'v1.2.0',
            fileName: 'SACR.R1.2.0_Pack.blend',
        });
        form.gitTagFormat = '{branch}/{prefix}{version}';
        form.multiBuild = false;
        form.fileNameTemplate = 'App-{version}.zip';
        expect(settingsPreview(form)).toEqual({
            gitTag: 'release/R1.2.0',
            fileName: 'App-1.2.0.zip',
        });
    });
});
