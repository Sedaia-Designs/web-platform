import { defineConfig } from 'vitest/config';

/**
 * Tests call the Hono app directly with `app.request()` in Node. Cloudflare's
 * `@cloudflare/vitest-pool-workers` would run them inside workerd, but it supports
 * only Vitest 4 while the workspace is on Vitest 5.
 */
export default defineConfig(() => ({
    root: import.meta.dirname,
    cacheDir: '../../node_modules/.vite/services/api-worker',
    // Mirrors the `~/*` path alias in tsconfig.app.json.
    resolve: {
        alias: [
            {
                find: /^~\//,
                replacement: `${import.meta.dirname}/src/`,
            },
        ],
    },
    test: {
        // Its own module cache: parallel test runs sharing one could delete it under each other
        fsModuleCachePath: `${import.meta.dirname}/../../node_modules/.vite/vitest/services/api-worker`,
        name: 'api-worker',
        watch: false,
        environment: 'node',
        include: ['src/**/*.{test,spec}.ts'],
        reporters: ['default'],
        coverage: {
            reportsDirectory: './test-output/vitest/coverage',
            provider: 'v8' as const,
        },
    },
}));
