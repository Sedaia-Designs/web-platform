// Subroutes shown in the expanded navbar, ported from the SolidJS business app's subrouters.
// Image paths are root-relative; the Vite dev/preview proxy and production rewrites serve them
// from assets.sedaia-designs.org.

import { socialLinks } from '#lib/content/links.ts';

export interface PreviewImage {
    src: string;
    alt: string;
}

/**
 * Content of a preview pane, shown as one column: title, body, then `image` when given.
 * `headerImage` replaces the text title with an image (the title becomes its alt text).
 */
export interface PreviewContent {
    title: string;
    body: string;
    image?: PreviewImage;
    headerImage?: PreviewImage;
}

export interface SubrouteLink {
    label: string;
    href: string;
    preview: PreviewContent;
}

export interface SubrouteGroup {
    /** Ribbon route that opens this group when hovered */
    href: string;
    /** Label of the group's own index link */
    label: string;
    /** Preview shown while no link in the group is hovered */
    preview: PreviewContent;
    links: SubrouteLink[];
}

export const isExternalHref = (href: string) => /^https?:\/\//.test(href);

/** Prefixes a link to one of the site's own pages with `origin`; external links are left as they are. */
export const siteHref = (href: string, origin: string) =>
    isExternalHref(href) ? href : `${origin}${href}`;

/** Whether a ribbon route is the current page or one of its descendants (`/` matches only itself). */
export function isActiveRoute(pathname: string, href: string): boolean {
    const path = pathname.replace(/(.)\/+$/, '$1');
    if (href === '/') return path === '/';
    return path === href || path.startsWith(`${href}/`);
}

export const subrouteGroups: SubrouteGroup[] = [
    {
        href: '/products',
        label: 'Products',
        preview: {
            title: 'Products',
            body: "Download tools and assets for Blender development and Minecraft animation. Explore the PyCharm plugin or Sakura's Character Rig to find features and releases.",
        },
        links: [
            {
                label: 'Blender Dev',
                href: '/products/plugins/blender-development',
                preview: {
                    title: 'Blender Development',
                    body: 'Explore Blender development projects.',
                    headerImage: {
                        src: '/images/graphics/blend-dev-prototype.avif',
                        alt: 'Blender Development graphic',
                    },
                    image: {
                        src: '/images/headers/blend-dev-prototype-screenshot-preview.avif',
                        alt: 'Blender Development interface preview',
                    },
                },
            },
            {
                label: 'SACR',
                href: '/products/assets/sakura-character-rig',
                preview: {
                    title: "Sakura's Character Rig",
                    body: 'Explore the Sakura Character Rig project.',
                    headerImage: {
                        src: '/images/graphics/character-rig-7-thumbnail.avif',
                        alt: 'Sakura Character Rig graphic',
                    },
                    image: {
                        src: '/images/headers/sr-gui-preview.avif',
                        alt: 'Sakura Character Rig interface preview',
                    },
                },
            },
        ],
    },
    {
        href: '/creations',
        label: 'Creations',
        preview: {
            title: 'Creations',
            body: 'Browse finished artwork and visual projects, including a gallery of Minecraft inspired 3D renders.',
        },
        links: [
            {
                label: 'Renders',
                href: '/creations/renders',
                preview: {
                    title: 'Render Gallery',
                    body: 'Explore a gallery of all of my Renders.',
                    image: {
                        src: '/creations/2025/renders/birthday-overlook/preview.webp',
                        alt: 'Birthday Overlook render showing Minecraft style artwork',
                    },
                },
            },
        ],
    },
    {
        href: '/extras',
        label: 'Extras',
        preview: {
            title: 'Explore Sedaia Designs',
            body: 'Visit related Sedaia Designs sites for product guides, artwork, videos, and source code.',
        },
        links: [
            {
                label: 'Documentation',
                href: 'https://docs.sedaia-designs.org',
                preview: {
                    title: 'Documentation ↗',
                    body: 'Read setup guides, product references, and release notes for Blender Development and Sakura Character Rig.',
                },
            },
            ...socialLinks.map((social) => ({
                label: social.label,
                href: social.href,
                preview: { title: social.label, body: social.description },
            })),
        ],
    },
];
