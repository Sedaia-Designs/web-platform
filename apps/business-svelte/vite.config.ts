import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import adapter from '@sveltejs/adapter-vercel';
import { sveltekit } from '@sveltejs/kit/vite';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

// Paths proxied to https://assets.sedaia-designs.org (keep in sync with `server.proxy`)
const cdnPathPattern = /^\/(images|downloads)\/|^\/creations\/[0-9]{4}\//;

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
            prerender: {
                handleHttpError: ({ status, path, message }) => {
                    // CDN assets are served through the dev proxy below and the rewrites in the root
                    // vercel.json, so they don't exist at build time; any other broken link fails the build.
                    if (status === 404 && cdnPathPattern.test(path)) return;
                    throw new Error(message);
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
            '/images/': {
                target: 'https://assets.sedaia-designs.org',
                changeOrigin: true,
            },
            '/downloads/': {
                target: 'https://assets.sedaia-designs.org',
                changeOrigin: true,
            },
            '^/creations/[0-9]{4}/': {
                target: 'https://assets.sedaia-designs.org',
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
