/// <reference types="vitest" />
import solid from '@solidjs/vite-plugin';
import * as path from 'node:path';
import { defineConfig } from 'vite';
import dts from 'unplugin-dts/vite';
import { fileURLToPath } from 'node:url';

export default defineConfig(() => ({
    root: import.meta.dirname,
    resolve: {
        alias: {
            '~': fileURLToPath(new URL('./src', import.meta.url)),
        },
    },
    cacheDir: '../../node_modules/.vite/packages/cdnHelpers',
    plugins: [
        solid(),
        dts({
            entryRoot: 'src',
            tsconfigPath: path.join(import.meta.dirname, 'tsconfig.lib.json'),
        }),
    ],
    build: {
        outDir: './dist',
        emptyOutDir: true,
        reportCompressedSize: true,
        commonjsOptions: {
            transformMixedEsModules: true,
        },
        lib: {
            entry: 'src/index.ts',
            name: '@sedaia/cdnHelpers',
            fileName: 'index',
            formats: ['es' as const],
        },
        rolldownOptions: {
            external: ['@solidjs/web', 'solid-js'],
        },
    },
    test: {
        name: '@sedaia/cdnHelpers',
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
