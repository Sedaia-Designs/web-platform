import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { CDN_ORIGIN } from '@sedaia/ui/config';

// The shared global styles and mixins, so components can `@use 'mixins'`
const sharedStyles = fileURLToPath(
    new URL('.', import.meta.resolve('@sedaia/ui/styles/app.scss')),
);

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
            // Every route is prerendered; the Worker (worker/index.ts) serves `build/` on Cloudflare
            // and redirects a path without a file to the business site
            adapter: adapter(),
            // Prerendered pages get this policy as a <meta> tag with hashes of SvelteKit's inline
            // scripts. The Worker moves it into a header, with `frame-ancestors` and a per-request
            // nonce for any inline script the Cloudflare zone injects, such as Bot Fight Mode's.
            csp: {
                mode: 'auto',
                directives: {
                    'default-src': ['self'],
                    'script-src': ['self'],
                    // Svelte's `style:` directives and transitions write inline styles
                    'style-src': ['self', 'unsafe-inline'],
                    // `data:` covers assets Vite inlines, such as the SVG favicon
                    'img-src': ['self', 'data:', CDN_ORIGIN],
                    'font-src': ['self'],
                    // The API (/v1 and /v2/creations) is same-origin, through the Worker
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
        // Which deployment links to the business site point at; see @sedaia/ui's sites.ts. Every
        // build of this site is deployed to production on Cloudflare; `vite dev` and tests are local.
        __SEDAIA_DEPLOYMENT__: JSON.stringify(
            command === 'build' ? 'production' : 'local',
        ),
    },
    ssr: {
        // A TypeScript source package: Vite has to transform it, as Node can't resolve its `.js`
        // import specifiers to the `.ts` files in development
        noExternal: ['@sedaia/seoHelpers'],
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
        port: 3003,
        proxy: {
            '/v1/': {
                target: 'http://localhost:8080',
                changeOrigin: true,
            },
            // Only the public renders tree: /v2/admin and /v2/ci stay off the site's origin
            '/v2/creations/': {
                target: 'http://localhost:8080',
                changeOrigin: true,
            },
        },
    },
    test: {
        // Its own module cache: parallel test runs sharing one could delete it under each other
        fsModuleCachePath: `${import.meta.dirname}/../../node_modules/.vite/vitest/frontends/portfolio-svelte`,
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
