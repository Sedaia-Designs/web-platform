import { describe, expect, it } from 'vitest';
import { insertHeading, sectionLevel } from './markdown';

describe('sectionLevel', () => {
    it('uses ## in a document without headings', () => {
        expect(sectionLevel('')).toBe(2);
        expect(sectionLevel('Just an intro.')).toBe(2);
    });

    it('follows the lowest level used, as changelogSections splits', () => {
        expect(sectionLevel('### Added\n\n#### Detail\n\n### Fixed')).toBe(3);
        expect(sectionLevel('# Title\n## Added')).toBe(1);
    });

    it('skips headings inside fenced code', () => {
        expect(sectionLevel('```\n# not a heading\n```\n### Added')).toBe(3);
        expect(sectionLevel('~~~~\n# a\n~~~\n# b\n~~~~\n## c')).toBe(2);
    });

    it('needs a space after the hashes', () => {
        expect(sectionLevel('#hashtag\n### Added')).toBe(3);
    });
});

describe('insertHeading', () => {
    it('starts an empty document with the heading', () => {
        expect(insertHeading('', 0, 0, 'Added')).toEqual({
            text: '## Added\n\n',
            caret: 10,
        });
    });

    it('puts the heading on its own line after the text before the caret', () => {
        const source = '## Added\n\n- Face rig';
        const edit = insertHeading(
            source,
            source.length,
            source.length,
            'Fixed',
        );
        expect(edit.text).toBe('## Added\n\n- Face rig\n\n## Fixed\n\n');
        expect(edit.caret).toBe(edit.text.length);
    });

    it('leaves a blank line for the new section before the text after the caret', () => {
        const source = 'Intro\n\n### Fixed\n- Bug';
        const at = source.indexOf('###');
        const edit = insertHeading(source, at, at, 'Added');
        expect(edit.text).toBe('Intro\n\n### Added\n\n\n\n### Fixed\n- Bug');
        expect(edit.text.slice(0, edit.caret)).toBe('Intro\n\n### Added\n\n');
    });

    it('replaces the selection', () => {
        const edit = insertHeading('a\nSELECTED\nb', 2, 10, 'Changed');
        expect(edit.text).toBe('a\n\n## Changed\n\n\n\nb');
    });
});
