import { describe, expect, it } from 'vitest';
import { normalizeTag, sameTags, suggestTags } from './tags';

describe('normalizeTag', () => {
    it('lowercases and joins words with underscores', () => {
        expect(normalizeTag('  Songs of War ')).toBe('songs_of_war');
        expect(normalizeTag('character-focus')).toBe('character_focus');
    });

    it('drops other characters and stray underscores', () => {
        expect(normalizeTag('Zelda!')).toBe('zelda');
        expect(normalizeTag('_a  -  b_')).toBe('a_b');
    });

    it('is empty when nothing usable is left', () => {
        expect(normalizeTag(' !? ')).toBe('');
    });
});

describe('suggestTags', () => {
    const known = [
        'taiga',
        'camping',
        'songs_of_war',
        'sacr',
        'cave',
        'minecraft',
    ];

    it('offers every unassigned tag, sorted, for an empty query', () => {
        expect(suggestTags(known, ['sacr', 'taiga'], '')).toEqual([
            'camping',
            'cave',
            'minecraft',
            'songs_of_war',
        ]);
    });

    it('ranks exact, then prefix, then contains, then in-order letters', () => {
        expect(
            suggestTags(['cave', 'cavern', 'scaves', 'cxaxvxe'], [], 'cave'),
        ).toEqual(['cave', 'cavern', 'scaves', 'cxaxvxe']);
    });

    it('matches typed words against underscored tags', () => {
        expect(suggestTags(known, [], 'songs war')).toEqual(['songs_of_war']);
        expect(suggestTags(known, [], 'sow')).toEqual(['songs_of_war']);
    });

    it('leaves out assigned tags and non-matches', () => {
        expect(suggestTags(known, ['camping'], 'ca')).toEqual([
            'cave',
            'minecraft',
        ]);
        expect(suggestTags(known, [], 'zelda')).toEqual([]);
    });
});

describe('sameTags', () => {
    it('matches the same tags in any order', () => {
        expect(sameTags(['cave', 'night'], ['night', 'cave'])).toBe(true);
        expect(sameTags([], [])).toBe(true);
    });

    it("doesn't match when a tag was added, removed or swapped", () => {
        expect(sameTags(['cave'], ['cave', 'night'])).toBe(false);
        expect(sameTags(['cave', 'night'], ['cave'])).toBe(false);
        expect(sameTags(['cave'], ['night'])).toBe(false);
    });
});
