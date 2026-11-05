/// <reference types='vitest' />
import { defineConfig } from 'vite';
import dts from 'unplugin-dts/vite';
import * as path from 'path';
import solid from '@solidjs/vite-plugin';
import { fileURLToPath } from 'node:url';

export default defineConfig(() => ({
    root: import.meta.dirname,
    resolve: {
        alias: {
            '~': fileURLToPath(new URL('./src', import.meta.url)),
        },
    },
    cacheDir: '../../node_modules/.vite/packages/ui',
    plugins: [
        solid(),
        dts({
            entryRoot: 'src',
            tsconfigPath: path.join(import.meta.dirname, 'tsconfig.lib.json'),
        }),
    ],
    // Uncomment this if you are using workers.
    // worker: {
    //  plugins: [],
    // },
    // Configuration for building your library.
    // See: https://vite.dev/guide/build.html#library-mode
    build: {
        outDir: './dist',
        emptyOutDir: true,
        reportCompressedSize: true,
        commonjsOptions: {
            transformMixedEsModules: true,
        },
        lib: {
            // Could also be a dictionary or array of multiple entry points.
            entry: 'src/index.ts',
            name: '@sedaia/ui',
            fileName: 'index',
            // Change this to the formats you want to support.
            // Don't forget to update your package.json as well.
            formats: ['es' as const],
        },
        rolldownOptions: {
            // External packages that should not be bundled into your library.
            // @sedaia/icons ships source, so the consuming app compiles it once for every package
            external: ['@solidjs/web', 'solid-js', /^@sedaia\/icons(\/|$)/],
        },
    },
    test: {
        name: 'ui',
        watch: false,
        globals: true,
        environment: 'jsdom',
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
