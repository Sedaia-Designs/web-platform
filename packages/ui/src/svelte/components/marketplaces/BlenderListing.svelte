<script lang="ts">
    // Install controls for a live Blender Extensions listing. Blender Extensions has no embed, so
    // "Drag and Drop into Blender" is a plain draggable link, built as the platform builds it.
    import { blenderDragUrl } from '@sedaia/lib';
    import type { ProductListing } from '@sedaia/types/api/v2/responses';
    import Anchor from '#lib/svelte/components/routing/Anchor.svelte';

    type Props = {
        listing: Extract<ProductListing, { platform: 'blender-extensions' }>;
    };

    let { listing }: Props = $props();

    const archives = $derived(listing.snapshot?.archives ?? []);
    const minimum = $derived(listing.snapshot?.blenderVersionMin ?? '');

    // One link per archive; with several, each says which OS builds it is for
    function label(platforms: string[]): string {
        if (archives.length < 2) return 'Drag and Drop into Blender';
        return `Drag and Drop into Blender (${platforms.length > 0 ? platforms.join(', ') : 'all platforms'})`;
    }

    // Without a minimum version, the plain archive link is all there is to drag
    function href(archive: (typeof archives)[number]): string {
        return minimum ? blenderDragUrl(archive, minimum) : archive.archiveUrl;
    }
</script>

<div class="blender">
    {#each archives as archive (archive.archiveUrl)}
        <Anchor href={href(archive)} draggable="true" external={false} emboss>
            {label(archive.platforms)}
        </Anchor>
    {/each}
    {#if listing.pageUrl}
        <Anchor href={listing.pageUrl}>View on {listing.name}</Anchor>
    {/if}
</div>

<style lang="scss">
    .blender {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.75rem;
    }
</style>
