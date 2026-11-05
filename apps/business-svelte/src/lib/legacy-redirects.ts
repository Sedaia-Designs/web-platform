// Page URLs of the SolidJS business site that moved in the SvelteKit app. External links and search
// results still point at them, so `src/hooks.server.ts` redirects them permanently.

export const legacyRedirects: Readonly<Record<string, string>> = {
    '/products/blender-development': '/products/plugins/blender-development',
    '/products/sakura-character-rig': '/products/assets/sakura-character-rig',
    '/terms-and-conditions': '/legal/terms',
    '/privacy-policy/web': '/legal/privacy',
    '/explore': '/extras',
};

/**
 * The new location of a moved page, keeping the query string (the product download links use
 * `?branch=&version=`), or null when the URL did not move. A trailing slash is ignored.
 */
export function legacyRedirect(url: URL): string | null {
    const path = url.pathname.replace(/(.)\/+$/, '$1');
    const target = legacyRedirects[path];
    return target ? `${target}${url.search}` : null;
}
