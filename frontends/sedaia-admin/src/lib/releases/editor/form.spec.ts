import { describe, expect, it } from 'vitest';
import { branch, listingDetail, project, releaseDetail } from '../fixtures';
import {
    displayMajor,
    gitTagUrl,
    listingVersionLabel,
    markdownBytes,
    parseVersion,
    releaseChanges,
    releaseCreateBody,
    releaseForm,
    releaseGitTag,
    savedListingVersions,
    versionEditable,
} from './form';

describe('parseVersion', () => {
    it('takes a version with or without its branch prefix', () => {
        expect(parseVersion('7.4.1', 'R')).toEqual({
            ok: true,
            version: '7.4.1',
        });
        expect(parseVersion(' R7.4.1 ', 'R')).toEqual({
            ok: true,
            version: '7.4.1',
        });
        expect(parseVersion('1.0.0-beta.3', 'B')).toEqual({
            ok: true,
            version: '1.0.0-beta.3',
        });
    });

    it("refuses another branch's prefix rather than dropping it", () => {
        const parsed = parseVersion('B7.4.1', 'R');
        expect(parsed.ok).toBe(false);
        expect(!parsed.ok && parsed.message).toMatch(/start with R .*not B/);
    });

    it('refuses malformed versions, as the table does', () => {
        for (const input of [
            '7.4',
            '07.4.1',
            '7.4.1-',
            '1.0.0-beta..1',
            '7.4.1+b',
        ]) {
            const parsed = parseVersion(input, 'R');
            expect(parsed.ok, input).toBe(false);
            expect(!parsed.ok && parsed.message, input).toMatch(/like 7.4.1/);
        }
        expect(parseVersion(`7.4.1-${'a'.repeat(64)}`, 'R').ok).toBe(false);
    });

    it('leaves an empty field to its required check', () => {
        expect(parseVersion('  ', 'R')).toEqual({
            ok: false,
            version: '',
            message: undefined,
        });
    });
});

describe('displayMajor', () => {
    it('joins the prefix with the first number', () => {
        expect(displayMajor('R', '7.4.1')).toBe('R7');
        expect(displayMajor('B', '12')).toBe('B12');
    });

    it('is empty until a number is typed', () => {
        expect(displayMajor('R', '')).toBe('');
        expect(displayMajor('R', 'x')).toBe('');
    });
});

describe('releaseGitTag', () => {
    it("fills the project's format", () => {
        expect(
            releaseGitTag(
                project({ gitTagFormat: '{branch}/{prefix}{version}' }),
                branch('beta'),
                '7.5.0',
            ),
        ).toBe('beta/B7.5.0');
    });
});

describe('gitTagUrl', () => {
    it("links to the tag in the project's repository", () => {
        expect(gitTagUrl('https://github.com/a/b/', 'v7.4.1')).toBe(
            'https://github.com/a/b/tree/v7.4.1',
        );
        expect(gitTagUrl('https://github.com/a/b', 'beta/B1')).toBe(
            'https://github.com/a/b/tree/beta%2FB1',
        );
    });

    it('is none without a repository or a tag', () => {
        expect(gitTagUrl(null, 'v1.0.0')).toBeUndefined();
        expect(gitTagUrl('https://github.com/a/b', '')).toBeUndefined();
    });
});

describe('markdownBytes', () => {
    it('counts trimmed UTF-8 bytes', () => {
        expect(markdownBytes('  é \n')).toBe(2);
    });
});

describe('versionEditable', () => {
    it('allows the branch and version to change only before publishing', () => {
        expect(versionEditable(undefined)).toBe(true);
        expect(versionEditable('draft')).toBe(true);
        for (const state of [
            'scheduled',
            'published',
            'hidden',
            'deleting',
        ] as const) {
            expect(versionEditable(state), state).toBe(false);
        }
    });
});

describe('releaseCreateBody', () => {
    it('sends empty texts as none and requires only with a version', () => {
        const form = releaseForm(undefined, 'release');
        expect(
            releaseCreateBody({
                ...form,
                version: ' R7.5.0 ',
                changelog: '\n## Added\n',
            }),
        ).toEqual({
            branchKey: 'release',
            version: 'R7.5.0',
            productName: null,
            requires: null,
            license: null,
            changelog: '## Added',
            notes: '',
        });
        expect(
            releaseCreateBody({
                ...form,
                requiresVersion: '5.0',
                requiresBasis: 'current at release',
            }).requires,
        ).toEqual({ version: '5.0', basis: 'current at release' });
    });
});

describe('releaseChanges', () => {
    const draft = releaseDetail({
        state: 'draft',
        publishDate: null,
        version: '7.5.0',
    });

    it('is empty for an untouched form', () => {
        const saved = releaseDetail();
        expect(releaseChanges(saved, releaseForm(saved, ''), 'R')).toEqual({});
    });

    it('compares as stored: trimmed, empty as none, without the prefix', () => {
        const form = {
            ...releaseForm(draft, ''),
            version: 'R7.5.0',
            changelog: `${draft.changelog}\n\n`,
            license: ' MIT ',
        };
        expect(releaseChanges(draft, form, 'R')).toEqual({});
    });

    it('sends only the fields that changed', () => {
        const form = {
            ...releaseForm(draft, ''),
            branchKey: 'beta',
            version: 'B7.5.0-rc.1',
            productName: 'Sakura Advanced Minecraft Rig',
            license: '',
            notes: 'Known issue',
        };
        expect(releaseChanges(draft, form, 'B')).toEqual({
            branchKey: 'beta',
            version: '7.5.0-rc.1',
            productName: 'Sakura Advanced Minecraft Rig',
            license: null,
            notes: 'Known issue',
        });
    });

    it('sends requires as a whole when its version or basis changes', () => {
        const saved = releaseDetail();
        const form = releaseForm(saved, '');
        expect(
            releaseChanges(
                saved,
                { ...form, requiresBasis: 'current at release' },
                'R',
            ),
        ).toEqual({
            requires: { version: '5.0', basis: 'current at release' },
        });
        expect(
            releaseChanges(saved, { ...form, requiresVersion: '' }, 'R'),
        ).toEqual({ requires: null });
        const none = releaseDetail({
            requiresVersion: null,
            requiresVersionBasis: null,
        });
        // The basis select keeps a value while the version is empty, which isn't a change
        expect(
            releaseChanges(
                none,
                {
                    ...releaseForm(none, ''),
                    requiresBasis: 'current at release',
                },
                'R',
            ),
        ).toEqual({});
    });

    it('leaves the branch and version out once published', () => {
        const saved = releaseDetail();
        const form = {
            ...releaseForm(saved, ''),
            branchKey: 'beta',
            version: '9.0.0',
        };
        expect(releaseChanges(saved, form, 'B')).toEqual({});
    });

    it("sends a version that doesn't parse as typed, for the API to refuse", () => {
        const form = { ...releaseForm(draft, ''), version: 'X7.5.0' };
        expect(releaseChanges(draft, form, 'R')).toEqual({ version: 'X7.5.0' });
    });
});

describe('listing versions', () => {
    const on = listingDetail({ id: 'on' });
    const second = listingDetail({ id: 'second', versionScheme: 'free' });
    const off = listingDetail({ id: 'off', perReleaseVersions: false });
    const listings = [on, second, off];

    it('labels an input with the snapshot name, the platform name, then the key', () => {
        expect(listingVersionLabel(on)).toBe("Sakura's Rig Interfaces version");
        expect(listingVersionLabel({ ...on, snapshot: null })).toBe(
            'Blender Extensions version',
        );
        expect(listingVersionLabel({ ...on, snapshot: null, name: null })).toBe(
            'blender-extensions version',
        );
    });

    it("prefills from the release, ignoring switched-off listings' entries", () => {
        const saved = releaseDetail({
            listingVersions: [
                { listingId: 'on', version: '3.1.0' },
                { listingId: 'off', version: '1.0.0' },
            ],
        });
        expect(savedListingVersions(saved, listings)).toEqual({ on: '3.1.0' });
        expect(releaseForm(saved, '', listings).listingVersions).toEqual({
            on: '3.1.0',
        });
    });

    it('creates with one trimmed entry per switched-on listing, a blank one as empty', () => {
        const form = {
            ...releaseForm(undefined, 'release'),
            version: '7.5.0',
            listingVersions: { on: ' 3.2.0 ', off: '9.9.9' },
        };
        expect(releaseCreateBody(form, listings).listingVersions).toEqual([
            { listingId: 'on', version: '3.2.0' },
            { listingId: 'second', version: '' },
        ]);
        // Nothing switched on: nothing is sent
        expect(releaseCreateBody(form, [off])).not.toHaveProperty(
            'listingVersions',
        );
    });

    it('sends every switched-on version once any changed, and nothing when none did', () => {
        const saved = releaseDetail({
            listingVersions: [
                { listingId: 'on', version: '3.1.0' },
                { listingId: 'second', version: 'nightly' },
                { listingId: 'off', version: '1.0.0' },
            ],
        });
        const form = releaseForm(saved, '', listings);
        expect(releaseChanges(saved, form, 'R', listings)).toEqual({});
        expect(
            releaseChanges(
                saved,
                {
                    ...form,
                    listingVersions: { ...form.listingVersions, on: '' },
                },
                'R',
                listings,
            ),
        ).toEqual({
            listingVersions: [
                { listingId: 'on', version: '' },
                { listingId: 'second', version: 'nightly' },
            ],
        });
    });

    it('counts a typed version on a release without one as a change', () => {
        const saved = releaseDetail();
        const form = {
            ...releaseForm(saved, '', listings),
            listingVersions: { second: 'nightly' },
        };
        expect(releaseChanges(saved, form, 'R', listings)).toEqual({
            listingVersions: [
                { listingId: 'on', version: '' },
                { listingId: 'second', version: 'nightly' },
            ],
        });
    });
});
