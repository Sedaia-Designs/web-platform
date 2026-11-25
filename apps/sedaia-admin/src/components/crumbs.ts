import type { RouteMatch } from '@solidjs/router';

/** One step of the breadcrumb trail. */
export interface Crumb {
    label: string;
    path: string;
}

/**
 * Builds the breadcrumb trail from the matched route chain, outermost first. Routes without a
 * `breadcrumb` (layouts, groups) are skipped, and a route matching the same path as the one
 * before it replaces that crumb, so an index route doesn't repeat its parent.
 */
export function toCrumbs(matches: readonly RouteMatch[]): Crumb[] {
    const crumbs: Crumb[] = [];
    for (const match of matches) {
        const breadcrumb = match.route.info?.breadcrumb;
        if (breadcrumb === undefined) continue;
        const label =
            typeof breadcrumb === 'function'
                ? breadcrumb(match.params)
                : breadcrumb;
        const crumb = { label, path: match.path };
        if (crumbs.at(-1)?.path === crumb.path)
            crumbs[crumbs.length - 1] = crumb;
        else crumbs.push(crumb);
    }
    return crumbs;
}
