import { fileRoutes } from 'filesystem-routing/vite';
import { defineConfig } from 'vitest/config';
import solid from '@solidjs/vite-plugin';
import { fileURLToPath } from 'node:url';

export default defineConfig({
    // Turnkey client mode: no index.html and no mount file — the plugin generates
    // the entries around src/App.tsx (wrapped in src/Document.tsx) and `vite build`
    // prerenders the shell into a purely static dist/client.
    plugins: [
        // `extensions` makes @solidjs/vite-plugin also compile the `?pick=` route
        // modules the fileRoutes plugin emits (their ids end in a query string).
        solid({ start: true, extensions: ['.jsx', '.tsx'], diagnostics: true }), // add `ssr: true` for streaming SSR
        fileRoutes({ types: true }),
    ],
    resolve: {
        alias: {
            '~': fileURLToPath(new URL('./src', import.meta.url)),
        },
    },
    server: {
        port: 3004,
        proxy: {
            // The public (/v1) and admin (/v2) APIs on the local Worker (`npx nx run api-worker:dev`),
            // matching the rewrites in vercel.json
            '/v1/': {
                target: 'http://localhost:8080',
                changeOrigin: true,
            },
            '/v2/': {
                target: 'http://localhost:8080',
                changeOrigin: true,
            },
            '/creations/': {
                target: 'https://assets.sedaia-designs.org',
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
