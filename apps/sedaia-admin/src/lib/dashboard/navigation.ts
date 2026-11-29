import { paths } from '~/router';
import type { NavGroupItem, NavItem, NavLinkItem, NavSection } from '~/types';

/** The shelf's first link, to the dashboard's own page. */
export const home: NavLinkItem = {
    name: 'Dashboard',
    icon: 'quick-access',
    path: String(paths.dashboard()),
};

/** The shelf's sections, below the dashboard link and the recent tools. */
export const sections: NavSection[] = [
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
        ],
    },
];

export function asGroup(item: NavItem): NavGroupItem | undefined {
    return 'routes' in item ? item : undefined;
}

/** Whether `pathname` is `path` or a page under it. */
export function isWithin(pathname: string, path: string): boolean {
    return pathname === path || pathname.startsWith(`${path}/`);
}
