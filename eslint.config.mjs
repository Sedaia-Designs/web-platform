import js from '@eslint/js';
import tsParser from '@typescript-eslint/parser';
import prettier from 'eslint-plugin-prettier';
import svelte from 'eslint-plugin-svelte';

export default [
    {
        ignores: [
            '**/dist/**',
            '**/node_modules/**',
            '.nx/**',
            '**/.claude/**',
            '**/coverage/**',
            'services/backup-worker/build/**',
            'frontends/business-svelte/build/**',
            'frontends/portfolio-svelte/build/**',
            '**/.svelte-kit/**',
            '**/.vercel/**',
            '**/.astro/**',
            '**/.wrangler/**',
            '**/vite.config.*.timestamp*',
            '**/vitest.config.*.timestamp*',
        ],
    },
    {
        ...js.configs.recommended,
        files: ['**/*.{js,cjs,mjs}'],
        languageOptions: {
            globals: {
                Buffer: 'readonly',
                console: 'readonly',
                fetch: 'readonly',
                process: 'readonly',
                URL: 'readonly',
            },
        },
    },
    {
        files: ['**/*.{ts,tsx,mts,cts}'],
        plugins: { prettier },
        languageOptions: {
            parser: tsParser,
            parserOptions: { sourceType: 'module' },
        },
        rules: {
            ...js.configs.recommended.rules,
            'no-undef': 'off',
            // The core rule reads a TypeScript function's overload signatures as redeclarations;
            // tsc reports real ones
            'no-redeclare': 'off',
            // The core rule counts parameter names in TypeScript function types, e.g. the
            // `path` in `downloadUrl(path: string): string`, as unused
            'no-unused-vars': [
                'error',
                { args: 'none', varsIgnorePattern: '^_' },
            ],
            'prettier/prettier': 'error',
        },
    },
    // Svelte components and runes modules. `prettier` turns off the plugin's formatting rules,
    // since prettier-plugin-svelte formats these files through `prettier/prettier`.
    ...svelte.configs.recommended,
    ...svelte.configs.prettier,
    {
        files: ['**/*.svelte', '**/*.svelte.ts', '**/*.svelte.js'],
        plugins: { prettier },
        languageOptions: {
            parserOptions: {
                // Parses `<script lang="ts">` blocks and `.svelte.ts` modules
                parser: tsParser,
                extraFileExtensions: ['.svelte'],
            },
        },
        rules: {
            ...js.configs.recommended.rules,
            // TypeScript and svelte-check already report undefined names, including globals
            'no-undef': 'off',
            // The core rule counts parameter names in TypeScript function types, e.g. the
            // `href` in `onhover?: (href: string) => void`, as unused. `_` marks an unused
            // `{#each}` item.
            'no-unused-vars': [
                'error',
                { args: 'none', varsIgnorePattern: '^_' },
            ],
            'prettier/prettier': 'error',
        },
    },
];
