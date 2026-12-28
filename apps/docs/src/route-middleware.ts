// Gives each product its own sidebar, like separate doc sets, and shows one version at a time.
//
// - On a product page, the sidebar becomes that product's group from astro.config.mjs, with only
//   the version being read (or the latest one, outside `versions/`) left in it. The version
//   picker in DocsSidebar.astro switches to the others.
// - On API reference pages (`/api/` for /v1, `/api/v2/` for /v2), the sidebar keeps Home and the
//   two API reference groups. They are still starlight-openapi's placeholders here; the plugin's
//   own middleware runs after this one and fills them in, then recomputes previous/next links.
// - Elsewhere (home, 404), the sidebar lists the products' overview pages and both API references.
//
// Previous/next links are recomputed from the narrowed sidebar so they never cross into another
// product or version.
//
// Groups that Starlight autogenerates from subfolders are labelled with the bare folder name
// (`guides`); those labels are put in sentence case (`Guides`).

import { defineRouteMiddleware } from '@astrojs/starlight/route-data';
import type { StarlightRouteData } from '@astrojs/starlight/route-data';
import {
    API_REFERENCE_BASE,
    API_REFERENCE_LABEL,
    API_V2_REFERENCE_BASE,
    API_V2_REFERENCE_LABEL,
    isApiReferencePath,
} from './lib/apiReference.ts';
import {
    getLatestVersion,
    locateEntry,
    products,
    versionGroupLabel,
} from './lib/products.ts';

type SidebarEntry = StarlightRouteData['sidebar'][number];
type SidebarLink = Extract<SidebarEntry, { type: 'link' }>;
type SidebarGroup = Extract<SidebarEntry, { type: 'group' }>;
type PrevNextConfig = StarlightRouteData['entry']['data']['prev'];

export const onRequest = defineRouteMiddleware((context) => {
    const route = context.locals.starlightRoute;
    const location = locateEntry(route.id);

    if (isApiReferencePath(context.url.pathname)) {
        const productLabels = new Set(products.map((product) => product.label));
        route.sidebar = route.sidebar.filter(
            (entry) => entry.type === 'link' || !productLabels.has(entry.label),
        );
        return;
    }

    if (!location) {
        route.sidebar = productOverviewSidebar(route.sidebar);
    } else {
        const group = route.sidebar.find(
            (entry): entry is SidebarGroup =>
                entry.type === 'group' &&
                entry.label === location.product.label,
        );
        if (!group) return;

        const activeVersion =
            location.version ?? getLatestVersion(location.product);
        const versionLabels = new Set(
            location.product.versions.map(versionGroupLabel),
        );
        route.sidebar = group.entries.filter(
            (entry) =>
                entry.type !== 'group' ||
                !versionLabels.has(entry.label) ||
                (activeVersion !== undefined &&
                    entry.label === versionGroupLabel(activeVersion)),
        );
    }

    route.sidebar = route.sidebar.map(labelFolderGroups);
    route.pagination = prevNextLinks(route.sidebar, route.entry.data);
});

/** `guides` → `Guides`, `rig-manager` → `Rig manager`; hand-written labels are left alone. */
function labelFolderGroups(entry: SidebarEntry): SidebarEntry {
    if (entry.type !== 'group') return entry;
    const label = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(entry.label)
        ? entry.label.charAt(0).toUpperCase() +
          entry.label.slice(1).replaceAll('-', ' ')
        : entry.label;
    return { ...entry, label, entries: entry.entries.map(labelFolderGroups) };
}

/** Home and other pages outside a product: Home, one link per product overview, and both API references. */
function productOverviewSidebar(sidebar: SidebarEntry[]): SidebarEntry[] {
    const home = sidebar.filter((entry) => entry.type === 'link');
    const overviews = products.flatMap((product) => {
        const group = sidebar.find(
            (entry): entry is SidebarGroup =>
                entry.type === 'group' && entry.label === product.label,
        );
        const overview = group && flatten(group.entries)[0];
        return overview ? [{ ...overview, label: product.label }] : [];
    });
    const apiReferences = [
        { label: API_REFERENCE_LABEL, base: API_REFERENCE_BASE },
        { label: API_V2_REFERENCE_LABEL, base: API_V2_REFERENCE_BASE },
    ].map(({ label, base }): SidebarLink => ({
        type: 'link',
        label,
        href: `/${base}/`,
        isCurrent: false,
        badge: undefined,
        attrs: {},
    }));
    return [...home, ...overviews, ...apiReferences];
}

function flatten(entries: SidebarEntry[]): SidebarLink[] {
    return entries.flatMap((entry) =>
        entry.type === 'link' ? [entry] : flatten(entry.entries),
    );
}

/** Same rules as Starlight's own prev/next links, including frontmatter `prev`/`next`. */
function prevNextLinks(
    sidebar: SidebarEntry[],
    config: { prev?: PrevNextConfig; next?: PrevNextConfig },
) {
    // External links such as "Product page ↗" are not pages to step through.
    const links = flatten(sidebar).filter((link) => link.href.startsWith('/'));
    const index = links.findIndex((link) => link.isCurrent);
    return {
        prev: applyConfig(
            index > 0 ? links[index - 1] : undefined,
            config.prev,
        ),
        next: applyConfig(
            index > -1 ? links[index + 1] : undefined,
            config.next,
        ),
    };
}

function applyConfig(
    link: SidebarLink | undefined,
    config: PrevNextConfig,
): SidebarLink | undefined {
    if (config === false) return undefined;
    if (config === true || config === undefined) return link;
    if (typeof config === 'string') return link && { ...link, label: config };
    if (link) {
        return {
            ...link,
            label: config.label ?? link.label,
            href: config.link ?? link.href,
            attrs: {},
        };
    }
    if (config.link && config.label) {
        return {
            type: 'link',
            label: config.label,
            href: config.link,
            isCurrent: false,
            badge: undefined,
            attrs: {},
        };
    }
    return undefined;
}
