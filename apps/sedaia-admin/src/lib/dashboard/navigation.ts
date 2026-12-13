import { paths } from '~/router';
import type { NavGroupItem, NavItem, NavLinkItem, NavSection } from '~/types';

// Both are built when the shelf renders, not when this module loads: router.ts and ~/api import
// each other, so reading `paths` at load would fail if router.ts ever imported this module.

/** The shelf's first link, to the dashboard's own page. */
export function home(): NavLinkItem {
    return {
        name: 'Dashboard',
        icon: 'quick-access',
        path: String(paths.dashboard()),
    };
}

/** The shelf's sections, below the dashboard link and the recent tools. */
export function sections(): NavSection[] {
    return [
        {
            heading: 'Asset Management',
            items: [
                {
                    name: 'Media',
                    icon: 'image-management',
                    routes: [
                        {
                            name: 'Renders',
                            path: String(paths.dashboard.renders()),
                        },
                    ],
                },
                {
                    name: 'Downloads',
                    icon: 'git',
                    routes: [
                        {
                            name: 'Releases',
                            path: String(paths.dashboard.releases()),
                        },
                    ],
                },
            ],
        },
    ];
}

export function asGroup(item: NavItem): NavGroupItem | undefined {
    return 'routes' in item ? item : undefined;
}

/** Whether `pathname` is `path` or a page under it. */
export function isWithin(pathname: string, path: string): boolean {
    return pathname === path || pathname.startsWith(`${path}/`);
}
