import { expect, test } from 'vitest';
import { parseReleaseNotes } from './release-notes.ts';

test('groups list lines, paragraphs, and inline code', () => {
    expect(
        parseReleaseNotes(
            'Contains multiple\nrig builds\n\n- Corrected `0` and `1` handling.\n- Removed bevels.\nTrailing note with `unclosed',
        ),
    ).toEqual([
        {
            type: 'paragraph',
            spans: [{ text: 'Contains multiple rig builds', code: false }],
        },
        {
            type: 'list',
            items: [
                [
                    { text: 'Corrected ', code: false },
                    { text: '0', code: true },
                    { text: ' and ', code: false },
                    { text: '1', code: true },
                    { text: ' handling.', code: false },
                ],
                [{ text: 'Removed bevels.', code: false }],
            ],
        },
        {
            type: 'paragraph',
            spans: [{ text: 'Trailing note with `unclosed', code: false }],
        },
    ]);
});

test('returns no blocks for blank notes', () => {
    expect(parseReleaseNotes(' \n\n ')).toEqual([]);
});
