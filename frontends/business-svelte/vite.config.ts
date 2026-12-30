import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
// A relative path: Vite loads this file with Node, which can't resolve the `.js` specifiers of
// @sedaia/lib's TypeScript source, while the bundler it loads the config with can
import { marketplaceEmbedOrigins } from '../../packages/lib/src/lib/marketplaces/index';
import { CDN_ORIGIN } from '@sedaia/ui/config';

// The shared global styles and mixins, so components can `@use 'mixins'`
const sharedStyles = fileURLToPath(
    new URL('.', import.meta.resolve('@sedaia/ui/styles/app.scss')),
);

// The registry's origins are all https:// URLs
const embedOrigins =
    marketplaceEmbedOrigins() as `https://${string}.${string}`[];

export default defineConfig(({ command }) => ({
    plugins: [
        sveltekit({
            // Enables `<style lang="scss">` in Svelte components.
            preprocess: vitePreprocess(),
            compilerOptions: {
                // Force runes mode for the project, except for libraries. Can be removed in svelte 6.
                runes: ({ filename }) =>
                    filename.split(/[/\\]/).includes('node_modules')
                        ? undefined
                        : true,
            },
            // Every page is prerendered; the Worker (worker/index.ts) serves `build/` on Cloudflare
            // and answers a path without a page with 404.html, which renders +error.svelte
            adapter: adapter({ fallback: '404.html' }),
            // Prerendered pages, the 404 page included, get this policy as a <meta> tag with hashes
            // of SvelteKit's inline scripts. The Worker moves it into a header, with
            // `frame-ancestors` and a per-request nonce for the scripts Cloudflare injects.
            csp: {
                mode: 'auto',
                directives: {
                    'default-src': ['self'],
                    // The marketplaces' official embeds (@sedaia/lib's registry) load their script and
                    // frame from their own origins, on every route, in dev and production alike
                    // Cloudflare Web Analytics' beacon, which the zone injects into every page; it
                    // reports to this origin's /cdn-cgi/rum. Bot Fight Mode's injected inline script
                    // runs with the nonce the Worker adds when it sends this policy as a header.
                    'script-src': [
                        'self',
                        ...embedOrigins,
                        'https://static.cloudflareinsights.com',
                    ],
                    // Svelte's `style:` directives and transitions write inline styles
                    'style-src': ['self', 'unsafe-inline'],
                    // `data:` covers assets Vite inlines, such as the SVG favicon
                    'img-src': ['self', 'data:', CDN_ORIGIN],
                    'font-src': ['self'],
                    'frame-src': embedOrigins,
                    // The API (/v1, the public /v2 trees and analytics events) is same-origin, through the Worker
                    'connect-src': ['self'],
                    'object-src': ['none'],
                    'base-uri': ['self'],
                    'form-action': ['self'],
                    'frame-ancestors': ['none'],
                },
            },
        }),
    ],
    define: {
        // Which deployment links to the portfolio site point at; see @sedaia/ui's sites.ts. Every
        // build of this site is deployed to production on Cloudflare; `vite dev` and tests are local.
        __SEDAIA_DEPLOYMENT__: JSON.stringify(
            command === 'build' ? 'production' : 'local',
        ),
    },
    ssr: {
        // TypeScript source packages: Vite has to transform them, as Node can't resolve their `.js`
        // import specifiers to the `.ts` files in development
        noExternal: ['@sedaia/api', '@sedaia/lib', '@sedaia/seoHelpers'],
    },
    css: {
        preprocessorOptions: {
            scss: {
                // Lets components `@use 'mixins'` without relative paths.
                loadPaths: [sharedStyles],
            },
        },
    },
    server: {
        port: 3002,
        proxy: {
            '/v1/': {
                target: 'http://localhost:8080',
                changeOrigin: true,
            },
            // Only the public /v2 trees: /v2/admin and /v2/ci stay off the site's origin
            '/v2/creations/': {
                target: 'http://localhost:8080',
                changeOrigin: true,
            },
            '/v2/products/': {
                target: 'http://localhost:8080',
                changeOrigin: true,
            },
            '/v2/analytics/events': {
                target: 'http://localhost:8080',
                changeOrigin: true,
            },
        },
    },
    test: {
        // Its own module cache: parallel test runs sharing one could delete it under each other
        fsModuleCachePath: `${import.meta.dirname}/../../node_modules/.vite/vitest/frontends/business-svelte`,
        expect: { requireAssertions: true },
        projects: [
            {
                extends: './vite.config.ts',
                test: {
                    name: 'client',
                    browser: {
                        enabled: true,
                        provider: playwright(),
                        instances: [{ browser: 'chromium', headless: true }],
                    },
                    include: ['src/**/*.svelte.{test,spec}.{js,ts}'],
                    exclude: ['src/lib/server/**'],
                },
            },

            {
                extends: './vite.config.ts',
                test: {
                    name: 'server',
                    environment: 'node',
                    include: [
                        'src/**/*.{test,spec}.{js,ts}',
                        'worker/**/*.{test,spec}.ts',
                    ],
                    exclude: ['src/**/*.svelte.{test,spec}.{js,ts}'],
                },
            },
        ],
    },
}));
