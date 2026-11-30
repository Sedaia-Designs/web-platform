/**
 * Turns typed text into the catalog's tag form: lowercase letters, digits and underscores, with
 * spaces and hyphens as underscores ("Songs of War" becomes `songs_of_war`). Empty when nothing
 * usable is left.
 */
export function normalizeTag(text: string): string {
    return text
        .trim()
        .toLowerCase()
        .replace(/[\s-]+/g, '_')
        .replace(/[^a-z0-9_]/g, '')
        .replace(/_+/g, '_')
        .replace(/^_|_$/g, '');
}

/**
 * How well `tag` matches `query`, lower being better: 0 exact, 1 prefix, 2 contains, 3 the
 * query's letters in order with anything between ("sow" matches `songs_of_war`). `null` when it
 * doesn't match.
 */
function matchRank(tag: string, query: string): number | null {
    if (tag === query) return 0;
    if (tag.startsWith(query)) return 1;
    if (tag.includes(query)) return 2;

    let next = 0;
    for (const char of tag) {
        if (char === query[next]) next++;
        if (next === query.length) return 3;
    }
    return null;
}

/**
 * The known tags to offer for `query`, leaving out those already assigned: every one,
 * alphabetically, for an empty query; otherwise the matches, best first.
 */
export function suggestTags(
    knownTags: readonly string[],
    assigned: readonly string[],
    query: string,
): string[] {
    const term = normalizeTag(query);
    const available = knownTags.filter((tag) => !assigned.includes(tag));
    if (!term) return available.toSorted();

    return available
        .map((tag) => ({ tag, rank: matchRank(tag, term) }))
        .filter(
            (match): match is { tag: string; rank: number } =>
                match.rank !== null,
        )
        .sort((a, b) => a.rank - b.rank || a.tag.localeCompare(b.tag))
        .map((match) => match.tag);
}

/** Whether two tag lists hold the same tags, in any order. */
export function sameTags(a: readonly string[], b: readonly string[]): boolean {
    const set = new Set(a);
    return set.size === new Set(b).size && b.every((tag) => set.has(tag));
}
