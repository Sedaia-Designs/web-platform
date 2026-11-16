import baseConfig from '../../eslint.config.mjs';

export default [
    ...baseConfig,
    {
        ignores: ['**/out-tsc', 'worker-configuration.d.ts'],
    },
    {
        // The core rule counts parameter names in TypeScript function types, e.g. the
        // `path` in `downloadUrl(path: string): string`, as unused. TypeScript's
        // noUnusedLocals still reports unused variables.
        files: ['**/*.ts'],
        rules: {
            'no-unused-vars': [
                'error',
                { args: 'none', varsIgnorePattern: '^_' },
            ],
        },
    },
];
