import { defineConfig } from 'vitest/config';
import solid from '@solidjs/vite-plugin';
import { fileURLToPath } from 'node:url';

export default defineConfig({
    // Turnkey client mode: no index.html and no mount file — the plugin generates
    // the entries around src/App.tsx (wrapped in src/Document.tsx) and `vite build`
    // prerenders the shell into a purely static dist/client.
    plugins: [
        // Routes are defined statically in src/router.ts
        solid({ start: true, diagnostics: true }), // add `ssr: true` for streaming SSR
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
            // matching worker/index.ts
            '/v1/': {
                target: 'http://localhost:8080',
                changeOrigin: true,
            },
            '/v2/': {
                target: 'http://localhost:8080',
                changeOrigin: true,
            },
            // The local Worker serves these from its simulated R2 bucket, so renders published
            // in dev show up, and fetches anything it doesn't have from the CDN. Needs
            // LOCAL_ASSETS=true in services/api-worker/.env (see src/lib/local-assets.ts).
            '/creations/': {
                target: 'http://localhost:8080',
                changeOrigin: true,
            },
        },
    },
    // jSquash finds its .wasm files beside its modules; pre-bundling would move them apart
    optimizeDeps: {
        exclude: ['@jsquash/resize', '@jsquash/webp'],
    },
    // The render variant worker imports modules, so it's built as one too
    worker: {
        format: 'es',
    },
    test: {
        // Its own module cache: parallel test runs sharing one could delete it under each other
        fsModuleCachePath: `${import.meta.dirname}/../../node_modules/.vite/vitest/frontends/sedaia-admin`,
        environment: 'jsdom',
        globals: false,
        setupFiles: ['./vitest-setup.ts'],
        // Each spec file needs its own modules: with `isolate: false`, files on one worker share
        // them, and vi.mock does nothing to a module an earlier file already loaded
        isolate: true,
    },
    build: {
        target: 'esnext',
        assetsInlineLimit: 0,
    },
});
