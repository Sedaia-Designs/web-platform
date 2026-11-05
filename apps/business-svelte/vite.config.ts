import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import adapter from '@sveltejs/adapter-vercel';
import { sveltekit } from '@sveltejs/kit/vite';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { CDN_ORIGIN } from './src/lib/cdn.ts';

export default defineConfig({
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
            adapter: adapter(),
            // Prerendered pages get this policy as a <meta> tag with hashes of SvelteKit's inline
            // scripts; server-rendered responses (404s) get it as a header with nonces. The meta tag
            // can't carry `frame-ancestors`, so the root vercel.json also sends X-Frame-Options.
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
                    // The API (/v1) and Vercel Web Analytics are same-origin
                    'connect-src': ['self'],
                    'object-src': ['none'],
                    'base-uri': ['self'],
                    'form-action': ['self'],
                    'frame-ancestors': ['none'],
                },
            },
        }),
    ],
    css: {
        preprocessorOptions: {
            scss: {
                // Lets components `@use 'mixins'` without relative paths.
                loadPaths: [
                    fileURLToPath(new URL('./src/lib/styles', import.meta.url)),
                ],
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
        },
    },
    test: {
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
                    include: ['src/**/*.{test,spec}.{js,ts}'],
                    exclude: ['src/**/*.svelte.{test,spec}.{js,ts}'],
                },
            },
        ],
    },
});
