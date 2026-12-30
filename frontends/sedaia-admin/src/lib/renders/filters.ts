import type { RenderResponse } from '@sedaia/types/api/v2/responses';

/** A yes/no filter that can also be left off: `any` matches both. */
export type Tristate = 'any' | 'yes' | 'no';

/** What the render list is narrowed by. Empty strings and `any` leave a filter off. */
export interface RenderFilters {
    /** Fuzzy-matched against the display name. */
    name: string;
    /** A render must have every one of these. */
    tags: string[];
    published: Tristate;
    hidden: Tristate;
    mature: Tristate;
    /** `YYYY-MM-DD`, inclusive; set, it leaves out unpublished renders. */
    publishedFrom: string;
    /** `YYYY-MM-DD`, inclusive; set, it leaves out unpublished renders. */
    publishedTo: string;
}

export const NO_FILTERS: RenderFilters = {
    name: '',
    tags: [],
    published: 'any',
    hidden: 'any',
    mature: 'any',
    publishedFrom: '',
    publishedTo: '',
};

/**
 * Fuzzy match: the search letters must appear in order, with anything between them ("ctynt"
 * matches "City at Night"). Whitespace in the search is ignored, and an empty search matches all.
 */
export function matchesName(name: string, search: string): boolean {
    const term = search.replace(/\s+/g, '');
    if (!term) return true;

    const pattern = [...term]
        .map((char) => char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('.*');
    return new RegExp(pattern, 'i').test(name);
}

function matchesTristate(value: boolean, filter: Tristate): boolean {
    return filter === 'any' || value === (filter === 'yes');
}

/** Whether `render` passes every filter that is on. */
export function matchesFilters(
    render: RenderResponse,
    filters: RenderFilters,
): boolean {
    const date = render.publishDate;
    // Publish dates are YYYY-MM-DD, so they compare correctly as strings
    if (filters.publishedFrom && (!date || date < filters.publishedFrom)) {
        return false;
    }
    if (filters.publishedTo && (!date || date > filters.publishedTo)) {
        return false;
    }

    return (
        matchesTristate(date !== null, filters.published) &&
        matchesTristate(render.hidden, filters.hidden) &&
        matchesTristate(render.mature, filters.mature) &&
        filters.tags.every((tag) => render.tags.includes(tag)) &&
        matchesName(render.displayName, filters.name)
    );
}

/** How many filters are on, counting each tag on its own. */
export function countActiveFilters(filters: RenderFilters): number {
    return (
        (filters.name.trim() ? 1 : 0) +
        filters.tags.length +
        (filters.published !== 'any' ? 1 : 0) +
        (filters.hidden !== 'any' ? 1 : 0) +
        (filters.mature !== 'any' ? 1 : 0) +
        (filters.publishedFrom ? 1 : 0) +
        (filters.publishedTo ? 1 : 0)
    );
}
