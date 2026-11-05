import { describe, expect, it } from 'vitest';
import { routePathsFromFiles } from './route-files.js';

describe('routePathsFromFiles', () => {
    it('reads SvelteKit pages, dropping (group) folders', () => {
        const files = [
            '/src/routes/(site)/+page.svelte',
            '/src/routes/(site)/+layout.svelte',
            '/src/routes/(site)/contact/+page.svelte',
            '/src/routes/(site)/products/plugins/[slug]/+page.svelte',
            '/src/routes/(site)/products/plugins/[slug]/+page.ts',
            '/src/routes/portfolio/+page.svelte',
            '/src/routes/+error.svelte',
        ];

        expect(
            routePathsFromFiles(files, {
                routesDir: '/src/routes',
                convention: 'sveltekit',
            }),
        ).toEqual({
            static: ['/', '/contact', '/portfolio'],
            dynamic: ['/products/plugins/[slug]'],
        });
    });

    it('reads Solid Router file routes, mapping index files to their folder', () => {
        // The layout of apps/business/src/routes
        const files = [
            './routes/index.tsx',
            './routes/contact.tsx',
            './routes/creations/index.tsx',
            './routes/creations/renders.tsx',
            './routes/privacy-policy/web.tsx',
            './routes/(marketing)/about.tsx',
            './routes/[...404].tsx',
            './routes/contact.test.tsx',
            './routes/styles.scss',
        ];

        expect(
            routePathsFromFiles(files, {
                routesDir: './routes/',
                convention: 'solid-router',
            }),
        ).toEqual({
            static: [
                '/',
                '/about',
                '/contact',
                '/creations',
                '/creations/renders',
                '/privacy-policy/web',
            ],
            dynamic: ['/[...404]'],
        });
    });

    it('rejects files outside the routes directory', () => {
        expect(() =>
            routePathsFromFiles(['/src/lib/page.svelte'], {
                routesDir: '/src/routes',
                convention: 'sveltekit',
            }),
        ).toThrow('outside');
    });
});
