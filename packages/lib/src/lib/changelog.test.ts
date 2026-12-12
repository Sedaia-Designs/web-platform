import { describe, expect, test } from 'vitest';
import { changelogSections } from './changelog.js';

/** Builds a document the way database/dev/releases_seed.sql does. */
function seedDocument(sections: Record<string, string>): string {
    return Object.entries(sections)
        .map(([title, body]) => `## ${title}\n\n${body}`)
        .join('\n\n');
}

describe('changelogSections', () => {
    test('returns nothing for an empty changelog', () => {
        expect(changelogSections('')).toEqual({ intro: '', sections: [] });
    });

    test('treats a changelog without headings as an intro', () => {
        expect(changelogSections('  Just some text.\n')).toEqual({
            intro: 'Just some text.',
            sections: [],
        });
    });

    test('round-trips the seed format', () => {
        const legacy = {
            Added: '- New face rig\n- Eye controls',
            Fixed: '* Arm IK flips\n\n  Second paragraph.',
            Notes: 'Requires Blender 4.2.',
        };
        const { intro, sections } = changelogSections(seedDocument(legacy));
        expect(intro).toBe('');
        expect(
            Object.fromEntries(sections.map((s) => [s.title, s.body])),
        ).toEqual(legacy);
    });

    test('keeps text before the first heading as the intro', () => {
        const result = changelogSections('A big update.\n\n## Added\n\nThings');
        expect(result).toEqual({
            intro: 'A big update.',
            sections: [{ title: 'Added', body: 'Things' }],
        });
    });

    test('splits a Keep a Changelog block on its ### headings', () => {
        const source =
            '### Added\n- One\n\n### Changed\n- Two\n#### Detail\nMore';
        expect(changelogSections(source).sections).toEqual([
            { title: 'Added', body: '- One' },
            { title: 'Changed', body: '- Two\n#### Detail\nMore' },
        ]);
    });

    test('keeps lower-level headings inside a section body', () => {
        const source = '## Added\n\n### Rig\n\nFace\n\n## Fixed\n\nBugs';
        expect(changelogSections(source).sections).toEqual([
            { title: 'Added', body: '### Rig\n\nFace' },
            { title: 'Fixed', body: 'Bugs' },
        ]);
    });

    test('ignores headings inside fenced code', () => {
        const source = [
            '## Added',
            '',
            '```md',
            '# Not a heading',
            '## Nor this',
            '```',
            '',
            '~~~~',
            '## Still code',
            '~~~',
            '## Still code after a short fence',
            '~~~~',
            '',
            '## Fixed',
            '',
            'Bugs',
        ].join('\n');
        const { sections } = changelogSections(source);
        expect(sections.map((s) => s.title)).toEqual(['Added', 'Fixed']);
        expect(sections[0].body).toContain('# Not a heading');
        expect(sections[0].body).toContain('## Still code after a short fence');
    });

    test('treats an unclosed fence as code to the end', () => {
        const source = '## Added\n\n```\n## Inside\n';
        expect(changelogSections(source).sections).toEqual([
            { title: 'Added', body: '```\n## Inside' },
        ]);
    });

    test('follows the ATX heading rules', () => {
        const source = [
            '#hashtag',
            '    ## indented code',
            '   ## Three spaces ##',
            '##\tTabbed',
            '## Ends in C#',
            '##',
        ].join('\n');
        expect(changelogSections(source)).toEqual({
            intro: '#hashtag\n    ## indented code',
            sections: [
                { title: 'Three spaces', body: '' },
                { title: 'Tabbed', body: '' },
                { title: 'Ends in C#', body: '' },
                { title: '', body: '' },
            ],
        });
    });

    test('keeps repeated titles as separate sections', () => {
        const source = '## Fixed\n\nOne\n\n## Fixed\n\nTwo';
        expect(changelogSections(source).sections).toEqual([
            { title: 'Fixed', body: 'One' },
            { title: 'Fixed', body: 'Two' },
        ]);
    });

    test('reads Windows line endings', () => {
        expect(
            changelogSections('## Added\r\n\r\n- One\r\n- Two\r\n').sections,
        ).toEqual([{ title: 'Added', body: '- One\n- Two' }]);
    });
});
