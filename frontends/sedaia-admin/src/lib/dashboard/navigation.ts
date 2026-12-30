import type { AccountRole } from '@sedaia/types/database';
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

/** Whether the role may open the Users page. The API checks again. */
export function canManageUsers(role: AccountRole | undefined): boolean {
    return role === 'sudoer' || role === 'root';
}

/** Whether the role may create, change, publish or delete renders; any role can read them. The API checks again. */
export function canEditRenders(role: AccountRole | undefined): boolean {
    return role === 'sudoer' || role === 'root';
}

/**
 * The shelf's sections, below the dashboard link and the recent tools, that `role` may see.
 * Sudoers and root get the audit log under Administration instead of Activity under "Your
 * account", since both open the same page.
 */
export function sections(role?: AccountRole): NavSection[] {
    const all: NavSection[] = [
        {
            heading: 'Asset Management',
            groups: [],
            routes: [
                {
                    name: 'Render Manager',
                    icon: 'image-management',
                    path: String(paths.dashboard.renders()),
                    description: 'Upload, edit and publish renders.',
                },
                {
                    name: 'Release Dashboard',
                    icon: 'git',
                    path: String(paths.dashboard.releases()),
                    description:
                        'Manage project releases, builds and marketplace listings.',
                },
            ],
        },
        {
            heading: 'Insights',
            groups: [],
            routes: [
                {
                    name: 'Analytics',
                    icon: 'globe',
                    path: String(paths.dashboard.analytics()),
                    description:
                        'Site traffic, downloads and other events, and storage used.',
                },
            ],
        },
    ];
    if (!canManageUsers(role)) {
        all.push({
            heading: 'Your account',
            groups: [],
            routes: [
                {
                    name: 'Activity',
                    icon: 'stopwatch',
                    path: String(paths.dashboard.audit()),
                    description: 'See recent sign-ins and changes.',
                },
            ],
        });
    }
    if (canManageUsers(role)) {
        all.push({
            heading: 'Administration',
            groups: [],
            routes: [
                {
                    name: 'Users',
                    icon: 'envelope',
                    path: String(paths.dashboard.users()),
                    description: 'Invite people and manage who can sign in.',
                },
                {
                    name: 'Audit log',
                    icon: 'heart-book',
                    path: String(paths.dashboard.audit()),
                    description: "Review every account's activity.",
                },
            ],
        });
    }
    return all;
}

export function asGroup(item: NavItem): NavGroupItem | undefined {
    return 'routes' in item ? item : undefined;
}

/** Whether `pathname` is `path` or a page under it. */
export function isWithin(pathname: string, path: string): boolean {
    return pathname === path || pathname.startsWith(`${path}/`);
}
