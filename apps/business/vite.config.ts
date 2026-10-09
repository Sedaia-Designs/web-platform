import { fileURLToPath } from 'node:url';
import { fileRoutes } from 'filesystem-routing/vite';
import { defineConfig } from 'vitest/config';
import solid from '@solidjs/vite-plugin';

export default defineConfig({
    root: fileURLToPath(new URL('.', import.meta.url)),
    resolve: {
        alias: {
            '~': fileURLToPath(new URL('./src', import.meta.url)),
        },
    },
    // Turnkey client mode: no index.html and no mount file — the plugin generates
    // the entries around src/App.tsx (wrapped in src/Document.tsx) and `vite build`
    // pre-renders the shell into a purely static dist/client.
    plugins: [
        // `extensions` makes @solidjs/vite-plugin also compile the `?pick=` route
        // modules the fileRoutes plugin emits (their ids end in a query string).
        solid({ start: true, extensions: ['.jsx', '.tsx'], diagnostics: true }), // add `ssr: true` for streaming SSR
        fileRoutes({ types: true }),
    ],
    server: {
        port: 3000,
        proxy: {
            '/v1/': {
                target: 'https://api.sedaia-designs.org',
                changeOrigin: true,
            },
            '/images/': {
                target: 'https://assets.sedaia-designs.org/',
                changeOrigin: true,
            },
            '/downloads/': {
                target: 'https://assets.sedaia-designs.org/',
                changeOrigin: true,
            },
            '/creations/': {
                target: 'https://assets.sedaia-designs.org/',
                changeOrigin: true,
            },
        },
    },
    test: {
        environment: 'jsdom',
        globals: false,
        setupFiles: ['./vitest-setup.ts'],
        // if you have few tests, try commenting this
        // out to improve performance:
        isolate: false,
    },
    build: {
        target: 'esnext',
        assetsInlineLimit: 0,
    },
});
