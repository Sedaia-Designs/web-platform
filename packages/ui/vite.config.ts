import { fileURLToPath } from 'node:url';
import solid from '@solidjs/vite-plugin';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

// Only used by Vitest; the package ships source and the apps compile it.
export default defineConfig({
    resolve: {
        alias: {
            '$app/state': fileURLToPath(
                new URL(
                    './src/svelte/test/app-state.svelte.ts',
                    import.meta.url,
                ),
            ),
        },
    },
    test: {
        // Its own module cache: parallel test runs sharing one could delete it under each other
        fsModuleCachePath: `${import.meta.dirname}/../../node_modules/.vite/vitest/packages/ui`,
        expect: { requireAssertions: true },
        projects: [
            {
                // Svelte components, in headless Chromium
                plugins: [svelte()],
                extends: './vite.config.ts',
                test: {
                    name: 'svelte',
                    browser: {
                        enabled: true,
                        provider: playwright(),
                        instances: [{ browser: 'chromium', headless: true }],
                    },
                    include: ['src/svelte/**/*.svelte.{test,spec}.{js,ts}'],
                },
            },
            {
                // Solid components, in jsdom
                plugins: [solid()],
                extends: './vite.config.ts',
                test: {
                    name: 'solid',
                    environment: 'jsdom',
                    include: ['src/solid/**/*.{test,spec}.{ts,tsx}'],
                },
            },
            {
                // Framework-neutral modules, in Node
                plugins: [svelte()],
                extends: './vite.config.ts',
                test: {
                    name: 'server',
                    environment: 'node',
                    include: ['src/**/*.{test,spec}.{js,ts}'],
                    exclude: [
                        'src/**/*.svelte.{test,spec}.{js,ts}',
                        'src/solid/**',
                    ],
                },
            },
        ],
    },
});
