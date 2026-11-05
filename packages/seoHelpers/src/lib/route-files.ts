// Keeps a sitemap in step with an app's file-based routes: pass the keys of an
// `import.meta.glob` over the route files, and every static page is listed without being
// registered by hand. Dynamic routes (`[slug]`, `[...rest]`) can't be listed from file names,
// so they are returned separately for the caller to expand, or to fail the build when a new one
// appears that the sitemap doesn't cover yet.

/**
 * The file-routing convention of an app.
 * - `sveltekit`: pages are `+page.svelte` files; `(group)` folders don't appear in the URL.
 * - `solid-router`: every `.tsx`/`.jsx`/`.ts`/`.js` file is a page, `index` files map to their
 *   folder, and `(group)` folders don't appear in the URL.
 */
export type RouteConvention = 'sveltekit' | 'solid-router';

export interface RouteFileOptions {
    /** The route directory prefix shared by the glob keys, e.g. `/src/routes` */
    routesDir: string;
    convention: RouteConvention;
}

export interface RoutePaths {
    /** URL paths of the pages without parameters, sorted, e.g. `['/', '/contact']` */
    static: string[];
    /** Route patterns with parameters, sorted, e.g. `['/products/[slug]']` */
    dynamic: string[];
}

const solidPagePattern = /\.(?:tsx|jsx|ts|js)$/;

/** The route path of a page file, or null when the file isn't a page in the convention. */
function routeOf(relative: string, convention: RouteConvention): string | null {
    const segments = relative.split('/');
    const file = segments.pop() ?? '';

    if (convention === 'sveltekit') {
        if (file !== '+page.svelte') return null;
    } else {
        if (!solidPagePattern.test(file) || /\.(?:spec|test)\./.test(file)) {
            return null;
        }
        const name = file.replace(solidPagePattern, '');
        if (name !== 'index') segments.push(name);
    }

    const visible = segments.filter(
        (segment) => segment !== '' && !/^\(.+\)$/.test(segment),
    );
    return `/${visible.join('/')}`;
}

/**
 * Splits route files into the static page paths a sitemap can list directly and the dynamic route
 * patterns the caller has to expand. Files outside `routesDir` are an error, since they mean the
 * glob and the options disagree.
 */
export function routePathsFromFiles(
    files: Iterable<string>,
    { routesDir, convention }: RouteFileOptions,
): RoutePaths {
    const prefix = routesDir.replace(/\/+$/, '') + '/';
    const statics = new Set<string>();
    const dynamics = new Set<string>();

    for (const file of files) {
        if (!file.startsWith(prefix)) {
            throw new Error(`Route file ${file} is outside ${routesDir}`);
        }
        const route = routeOf(file.slice(prefix.length), convention);
        if (route === null) continue;
        (route.includes('[') ? dynamics : statics).add(route);
    }

    return { static: [...statics].sort(), dynamic: [...dynamics].sort() };
}
