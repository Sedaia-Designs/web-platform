// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import svelte from '@astrojs/svelte';
import vercel from '@astrojs/vercel';
import { versionSidebarGroups } from './src/lib/products.ts';

export default defineConfig({
    site: 'https://docs.sedaia-designs.org',
    // Pages are prerendered; only /<product>/latest/* runs as a Vercel Function. The /v1 proxy and
    // the CDN redirects live in vercel.json.
    adapter: vercel(),
    integrations: [
        svelte(),
        starlight({
            title: 'Sedaia Docs',
            description:
                'Project documentation for Sakura Character Rig, Blender Dev, and Sakura Rig Utilities.',
            favicon: '/favicon.svg',
            customCss: ['./src/styles/docs.scss'],
            components: {
                Footer: './src/components/DocsFooter.astro',
                MarkdownContent: './src/components/DocsMarkdownContent.astro',
                Sidebar: './src/components/DocsSidebar.astro',
            },
            // Narrows each page's sidebar to its product and version; see src/lib/products.ts.
            routeMiddleware: './src/route-middleware.ts',
            // Each product's top-level group must keep its `label` from src/lib/products.ts, and its
            // version groups come from versionSidebarGroups(); the route middleware matches on both.
            sidebar: [
                { label: 'Home', link: '/' },
                {
                    label: 'SACR',
                    items: [
                        { slug: 'sacr' },
                        {
                            label: 'Product page ↗',
                            link: 'https://www.sedaia-designs.org/products/sakura-character-rig',
                        },
                        ...versionSidebarGroups('sacr'),
                        {
                            label: 'Historical documentation',
                            collapsed: true,
                            items: [
                                { slug: 'sacr/historical' },
                                {
                                    label: 'Changelogs',
                                    collapsed: true,
                                    items: [
                                        {
                                            autogenerate: {
                                                directory:
                                                    'sacr/historical/changelogs',
                                            },
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
                {
                    label: 'Blender Dev',
                    items: [
                        { slug: 'blender-dev' },
                        {
                            label: 'Product page ↗',
                            link: 'https://www.sedaia-designs.org/products/blender-development',
                        },
                        ...versionSidebarGroups('blender-dev'),
                        {
                            label: 'Development',
                            collapsed: true,
                            items: [
                                {
                                    autogenerate: {
                                        directory: 'blender-dev/development',
                                    },
                                },
                            ],
                        },
                        {
                            label: 'Historical documentation',
                            collapsed: true,
                            items: [
                                { slug: 'blender-dev/historical' },
                                {
                                    label: 'Changelogs',
                                    collapsed: true,
                                    items: [
                                        {
                                            autogenerate: {
                                                directory:
                                                    'blender-dev/historical/changelogs',
                                            },
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
                {
                    label: 'Sakura Rig Utilities',
                    items: [
                        { slug: 'rig-utilities' },
                        { slug: 'rig-utilities/installation' },
                        {
                            label: 'Rig Manager',
                            items: [
                                {
                                    autogenerate: {
                                        directory: 'rig-utilities/rig-manager',
                                    },
                                },
                            ],
                        },
                        {
                            label: 'Contributing',
                            collapsed: true,
                            items: [
                                {
                                    autogenerate: {
                                        directory: 'rig-utilities/contributing',
                                    },
                                },
                            ],
                        },
                    ],
                },
            ],
        }),
    ],
});
