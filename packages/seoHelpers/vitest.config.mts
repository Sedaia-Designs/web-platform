import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
    root: import.meta.dirname,
    cacheDir: '../../node_modules/.vite/packages/seoHelpers',
    test: {
        // Its own module cache: parallel test runs sharing one could delete it under each other
        fsModuleCachePath: `${import.meta.dirname}/../../node_modules/.vite/vitest/packages/seoHelpers`,
        name: '@sedaia/seoHelpers',
        watch: false,
        globals: true,
        environment: 'node',
        include: [
            '{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}',
        ],
        reporters: ['default'],
        coverage: {
            reportsDirectory: './test-output/vitest/coverage',
            provider: 'v8' as const,
        },
    },
}));
