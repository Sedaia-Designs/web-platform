<script lang="ts">
    // Install controls for a live JetBrains Marketplace listing. The official widget and the IDE's
    // Marketplace tab install from the default channel only, so a mapped named channel gets its
    // repository URL and the steps to add it instead. See §6 of the marketplace listings plan.
    import { jetBrainsChannelRepositoryUrl } from '@sedaia/lib';
    import type { ProductListing } from '@sedaia/types/api/v2/responses';
    import Anchor from '#lib/svelte/components/routing/Anchor.svelte';
    import CopyField from './CopyField.svelte';
    import { loadJetBrainsWidget } from './embed-script';

    type Props = {
        listing: Extract<ProductListing, { platform: 'jetbrains-marketplace' }>;
    };

    let { listing }: Props = $props();

    const updates = $derived(listing.snapshot?.updates ?? []);
    const defaultUpdate = $derived(
        updates.find((update) => update.channel === ''),
    );
    // Updates are newest first, so the first one seen per channel is the newest
    const channelUpdates = $derived(
        updates.filter(
            (update, index) =>
                update.channel !== '' &&
                updates.findIndex(
                    (other) => other.channel === update.channel,
                ) === index,
        ),
    );

    let widgetElement = $state<HTMLElement>();
    let widgetFailed = $state(false);

    // The widget renders its iframe into the element, so the element stays empty of Svelte markup
    $effect(() => {
        const element = widgetElement;
        const pluginId = listing.fields.pluginId;
        if (!element) return;
        let cancelled = false;
        loadJetBrainsWidget()
            .then((widget) => {
                if (!cancelled) {
                    // A new plugin id replaces the previous frame rather than adding a second
                    element.replaceChildren();
                    widget.setupMarketplaceWidget('install', pluginId, element);
                }
            })
            .catch(() => {
                if (!cancelled) widgetFailed = true;
            });
        return () => {
            cancelled = true;
        };
    });
</script>

<div class="jetbrains">
    {#if defaultUpdate}
        <div class="widget" bind:this={widgetElement}></div>
        {#if widgetFailed}
            <p class="note">
                The install button couldn't be loaded. Use the Marketplace page
                to install.
            </p>
        {/if}
    {/if}

    {#each channelUpdates as update (update.channel)}
        <section
            class="channel"
            aria-label="{update.branchKey} {update.version}"
        >
            <h4>{update.branchKey} {update.version}</h4>
            <p>
                This version is on the “{update.channel}” channel, which the
                Marketplace tab in the IDE doesn't show.
                <Anchor href={update.pageUrl}>
                    {update.version} on the Marketplace
                </Anchor>
            </p>
            <CopyField
                label="Repository for {update.branchKey} {update.version}"
                value={jetBrainsChannelRepositoryUrl(update.channel)}
            />
            <details>
                <summary>How to add this repository</summary>
                <ol>
                    <li>
                        In the IDE, open Settings → Plugins, then choose ⚙ →
                        Manage Plugin Repositories.
                    </li>
                    <li>Add the repository address above.</li>
                    <li>
                        Go to the Marketplace tab, search for {listing.snapshot
                            ?.name ?? 'the plugin'} and install it.
                    </li>
                </ol>
            </details>
        </section>
    {/each}

    {#if listing.pageUrl}
        <Anchor href={listing.pageUrl}>View on {listing.name}</Anchor>
    {/if}
</div>

<style lang="scss">
    .jetbrains {
        display: flex;
        flex-direction: column;
        align-items: start;
        gap: 0.75rem;
    }

    // Room for the 245 × 48 frame, so the page doesn't jump when it appears
    .widget {
        min-height: 48px;
    }

    .channel {
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
        width: 100%;

        h4,
        p {
            margin: 0;
        }
    }

    .note {
        margin: 0;
        font-size: var(--text-sm);
    }
</style>
