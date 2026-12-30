import { defineCollection } from 'astro:content';
import { docsLoader } from '@astrojs/starlight/loaders';
import { docsSchema } from '@astrojs/starlight/schema';

/**
 * Entry ids, and so URLs, from file paths, like Astro's default but keeping periods, so version
 * folders such as `versions/7.4.1/` read as version numbers instead of being slugified to `741`.
 * A `slug` in frontmatter still wins.
 */
function generateId({
    entry,
    data,
}: {
    entry: string;
    data: Record<string, unknown>;
}): string {
    if (typeof data.slug === 'string') return data.slug;
    const segments = entry
        .replace(/\.(md|mdx|mdoc)$/, '')
        .split('/')
        .map((segment) =>
            segment
                .toLowerCase()
                .trim()
                .replace(/\s+/g, '-')
                .replace(/[^\p{L}\p{N}._-]/gu, ''),
        );
    if (segments.length > 1 && segments.at(-1) === 'index') segments.pop();
    return segments.join('/');
}

export const collections = {
    docs: defineCollection({
        loader: docsLoader({ generateId }),
        schema: docsSchema(),
    }),
};
