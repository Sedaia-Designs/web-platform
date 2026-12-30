/**
 * The breadcrumb for a project's pages, from its slug: `sakura-character-rig` reads as
 * `Sakura Character Rig`. Crumbs are built from the route params alone, before the project
 * loads, so this stands in for its name.
 */
export function projectCrumb(slug: string | undefined): string {
    if (!slug) return 'Project';
    return slug
        .split('-')
        .filter(Boolean)
        .map((word) => word[0].toUpperCase() + word.slice(1))
        .join(' ');
}
