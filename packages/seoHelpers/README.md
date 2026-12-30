# SEO helpers

Framework-independent helpers for search and link-preview metadata, shared by the SvelteKit and SolidJS apps. The package has no runtime dependencies and is imported from source, so it needs no build step.

- `renderSitemap(origin, entries)` renders `sitemap.xml` from root-relative page paths. It sorts and deduplicates them, and throws on a malformed path, date, or priority.
- `routePathsFromFiles(files, { routesDir, convention })` keeps a sitemap up to date with file-based routes. Pass it the keys of an `import.meta.glob` over the route files (`sveltekit` or `solid-router` convention). It returns the static page paths, which can be listed as they are, and the dynamic route patterns, which the app expands (for example, one path per product) or rejects so a new dynamic route fails the build until the sitemap covers it.
- `openGraphTags(page)` builds the Open Graph and Twitter card `<meta>` attributes for a page. It requires absolute URLs and rejects AVIF images, which link previews don't reliably show.

To use it in an app, add `"@sedaia/seoHelpers": "workspace:*"` to the app's dependencies and import from `@sedaia/seoHelpers`. `frontends/business-svelte/src/routes/sitemap.xml/+server.ts` shows the sitemap in use.

## Tests

Run `npx nx run @sedaia/seoHelpers:test`.
