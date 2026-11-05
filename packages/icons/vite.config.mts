/// <reference types='vitest' />
import { defineConfig } from 'vite';
import solid from '@solidjs/vite-plugin';

// Only used by Vitest; the package ships source and has no build step.
// svelte-check reads svelte.config.js instead, so this file needs no Svelte plugin.
export default defineConfig(() => ({
    root: import.meta.dirname,
    cacheDir: '../../node_modules/.vite/packages/icons',
    plugins: [solid()],
    test: {
        name: '@sedaia/icons',
        watch: false,
        globals: true,
        environment: 'jsdom',
        include: ['src/**/*.{test,spec}.{ts,tsx}'],
        reporters: ['default'],
    },
}));
