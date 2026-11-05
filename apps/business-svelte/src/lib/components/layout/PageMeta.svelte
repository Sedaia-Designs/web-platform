<script lang="ts">
    // A page's document title, description, canonical URL, and Open Graph and Twitter card tags.
    // Every page renders one. The canonical URL is on the production business domain, so copies of a
    // page served on other hosts (the dev hosts, the personal domain) point search engines back to it.
    import { page } from '$app/state';
    import { openGraphTags } from '@sedaia/seoHelpers';
    import { cdnUrl } from '#lib/cdn.ts';
    import {
        DEFAULT_SHARE_IMAGE,
        SITE_NAME,
        SITE_ORIGIN,
        type ShareImage,
    } from '#lib/site.ts';

    let {
        title,
        description,
        image,
        type = 'website',
        siteName = SITE_NAME,
        canonical,
    }: {
        /** Page title, without the site name; omit it on the home page */
        title?: string;
        description: string;
        /** Defaults to the site's shared render */
        image?: ShareImage;
        type?: 'website' | 'article' | 'profile';
        siteName?: string;
        /** Absolute canonical URL; defaults to this page's path on the business domain */
        canonical?: string;
    } = $props();

    const url = $derived(canonical ?? `${SITE_ORIGIN}${page.url.pathname}`);
    const shareImage = $derived(image ?? DEFAULT_SHARE_IMAGE);
    const tags = $derived(
        openGraphTags({
            title: title ?? siteName,
            description,
            url,
            siteName,
            type,
            image: {
                url: cdnUrl(shareImage.path),
                alt: shareImage.alt,
                width: shareImage.width,
                height: shareImage.height,
            },
        }),
    );
</script>

<svelte:head>
    <title>{title ? `${title} - ${siteName}` : siteName}</title>
    <meta name="description" content={description} />
    <link rel="canonical" href={url} />
    {#each tags as tag ('property' in tag ? tag.property : tag.name)}
        <meta {...tag} />
    {/each}
</svelte:head>
