// Stand-in for SvelteKit's `$app/state` in the package's tests, which run without a SvelteKit app.
// Tests can change `page.url` to render a component as if on another route.
export const page = $state({ url: new URL('http://localhost/') });
