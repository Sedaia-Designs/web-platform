import { defineConfig } from 'vitest/config';

// Only the Worker has tests; the site itself is checked by `astro build` and `astro check`.
export default defineConfig({
    test: {
        environment: 'node',
        include: ['worker/**/*.spec.ts'],
        // Its own module cache: parallel test runs sharing one could delete it under each other
        fsModuleCachePath: `${import.meta.dirname}/../../node_modules/.vite/vitest/frontends/docs`,
    },
});
