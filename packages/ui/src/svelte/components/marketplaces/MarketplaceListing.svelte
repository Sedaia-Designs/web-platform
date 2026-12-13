<script lang="ts">
    // One of a product's listings on an outside marketplace. A `live` listing shows its platform's
    // install control; any other state shows the platform's name with the status. A new platform is
    // one more entry in `controls`. See §9 of the marketplace listings plan.
    import type { Component } from 'svelte';
    import type {
        MarketplacePlatformKey,
        ProductListing,
    } from '@sedaia/types/api/v2/responses';
    import BlenderListing from './BlenderListing.svelte';
    import JetBrainsListing from './JetBrainsListing.svelte';

    type Props = { listing: ProductListing };

    // Each platform's component takes its own variant of the listing
    const controls: {
        [Key in MarketplacePlatformKey]: Component<{
            listing: Extract<ProductListing, { platform: Key }>;
        }>;
    } = {
        'jetbrains-marketplace': JetBrainsListing,
        'blender-extensions': BlenderListing,
    };

    const statusNames = {
        unavailable: 'Unavailable',
        missing: 'Missing',
        error: 'Error',
    } as const;

    let { listing }: Props = $props();

    const Controls = $derived(
        controls[listing.platform] as Component<{ listing: ProductListing }>,
    );
</script>

<div
    class="marketplace-listing"
    data-platform={listing.platform}
    data-state={listing.state}
>
    {#if listing.state === 'live'}
        <Controls {listing} />
    {:else if listing.state === 'pending'}
        <p>Coming to {listing.name}, pending approval</p>
    {:else}
        <p>
            <strong>{listing.name}</strong>
            <span class="status">{statusNames[listing.state]}</span>
        </p>
    {/if}
</div>

<style lang="scss">
    p {
        margin: 0;
    }

    .status::before {
        content: '· ';
    }
</style>
