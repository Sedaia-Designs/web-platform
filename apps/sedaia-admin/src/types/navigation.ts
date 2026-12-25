import type { IconName } from '@sedaia/icons/solid';

/** A route the shelf links to. */
export interface NavRoute {
    name: string;
    icon?: IconName;
    path: string;
    /** What the tool is for, shown on its card on the home page. */
    description?: string;
}

/** A top-level link, shown beside the groups with its own icon. */
export interface NavLinkItem extends NavRoute {
    icon?: IconName;
}

/** A collapsible menu holding the routes of one area. */
export interface NavGroupItem {
    name: string;
    icon?: IconName;
    routes: NavRoute[];
}

export type NavItem = NavLinkItem | NavGroupItem;

/** A run of items under a heading. The heading only labels the section; it is not a link. */
export interface NavSection {
    heading?: string;
    groups?: NavItem[];
    routes?: NavRoute[];
}
