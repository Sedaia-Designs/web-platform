import baseConfig from '../../eslint.config.mjs';
import nx from '@nx/eslint-plugin';

export default [
    ...baseConfig,
    {
        files: ['**/*.json'],
        plugins: { '@nx': nx },
        rules: {
            '@nx/dependency-checks': [
                'error',
                {
                    ignoredFiles: [
                        '{projectRoot}/eslint.config.{js,cjs,mjs,ts,cts,mts}',
                        '{projectRoot}/vite.config.{js,ts,mjs,mts}',
                    ],
                    // A source-only (unbuilt) package, so the rule assumes it's bundled; the
                    // library build keeps it external, so the built dist still imports it
                    ignoredDependencies: ['@sedaia/icons'],
                },
            ],
        },
        languageOptions: {
            parser: await import('jsonc-eslint-parser'),
        },
    },
    {
        ignores: ['**/out-tsc'],
    },
];
