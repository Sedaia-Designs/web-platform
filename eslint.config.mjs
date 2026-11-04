import js from '@eslint/js';
import tsParser from '@typescript-eslint/parser';
import prettier from 'eslint-plugin-prettier';

export default [
    {
        ignores: [
            '**/dist/**',
            '**/node_modules/**',
            '.nx/**',
            '.agents/**',
            '.opencode/**',
            '**/coverage/**',
            '**/.svelte-kit/**',
            '**/.vercel/**',
            '**/vite.config.*.timestamp*',
            '**/vitest.config.*.timestamp*',
        ],
    },
    {
        ...js.configs.recommended,
        files: ['**/*.{js,cjs,mjs}'],
        languageOptions: {
            globals: {
                console: 'readonly',
                process: 'readonly',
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
            'prettier/prettier': 'error',
        },
    },
];
