<script lang="ts">
    import { onMount } from 'svelte';
    import {
        Anchor,
        MatureNotice,
        PageMeta,
        RenderModal,
    } from '@sedaia/ui/svelte';
    import {
        getRenderCatalog,
        groupRendersByYear,
        renderAssetUrl,
        type RenderCatalog,
    } from '@sedaia/ui';
    import PageHeader from '#lib/components/layout/PageHeader.svelte';

    const PLACEHOLDER_COUNT = 8;

    // The page is prerendered, so the catalog is fetched in the browser only
    let catalog = $state<Promise<RenderCatalog>>();
    let modal = $state<RenderModal>();

    const load = () => (catalog = getRenderCatalog());

    onMount(load);
</script>

<PageMeta
    title="Renders"
    description="A gallery of Minecraft inspired 3D renders by Sedaia Designs."
/>

<PageHeader
    title="Renders"
    description="A gallery of Minecraft inspired 3D renders."
    image="/creations/2025/renders/birthday-overlook/preview.webp"
    credit="Birthday Overlook"
/>

{#snippet placeholders()}
    <div class="grid" role="status" aria-label="Loading renders">
        {#each { length: PLACEHOLDER_COUNT } as _, i (i)}
            <span class="tile skeleton" aria-hidden="true"></span>
        {/each}
    </div>
{/snippet}

<div class="gallery">
    {#if catalog}
        {#await catalog}
            {@render placeholders()}
        {:then renders}
            {#each groupRendersByYear(renders) as group (group.year)}
                <section aria-labelledby="renders-{group.year}">
                    <h2 id="renders-{group.year}">
                        {group.year}
                        <span class="count">{group.renders.length}</span>
                    </h2>
                    <ul class="grid">
                        {#each group.renders as render (render.id)}
                            <li>
                                <button
                                    class="tile"
                                    class:mature={render.mature}
                                    type="button"
                                    aria-label={render.mature
                                        ? `${render.displayName}, mature content`
                                        : undefined}
                                    onclick={() => modal?.open(render)}
                                >
                                    <img
                                        src={renderAssetUrl(
                                            render,
                                            'thumbnail.webp',
                                        )}
                                        srcset="{renderAssetUrl(
                                            render,
                                            'thumbnail.webp',
                                        )} 320w, {renderAssetUrl(
                                            render,
                                            'preview.webp',
                                        )} 1920w"
                                        sizes="(width < 40rem) calc(100vw - 2rem), 20rem"
                                        alt=""
                                        loading="lazy"
                                        width="320"
                                        height="180"
                                    />
                                    {#if render.mature}
                                        <MatureNotice />
                                    {/if}
                                    <span class="caption"
                                        >{render.displayName}</span
                                    >
                                </button>
                            </li>
                        {/each}
                    </ul>
                </section>
            {:else}
                <p class="message">No renders have been published yet.</p>
            {/each}
        {:catch}
            <p class="message" role="alert">
                The render gallery could not be loaded.
                <button class="button" type="button" onclick={load}
                    >Retry</button
                >
            </p>
        {/await}
    {:else}
        {@render placeholders()}
    {/if}

    <aside class="notice" aria-labelledby="gallery-notice-title">
        <h2 id="gallery-notice-title">Gallery Notice</h2>
        <p>
            Original creative elements of these renders © Sedaia Designs.
            Noncommercial sharing is permitted with credit to Sedaia Designs and
            a link to the original page when shared online. Selling, commercial
            use, AI training, and dataset use are not authorized by Sedaia
            Designs. Minecraft assets belong to Mojang and Microsoft. See the <Anchor
                href="/legal/terms">Render Use Terms</Anchor
            >.
        </p>
        <p>
            NOT AN OFFICIAL MINECRAFT PRODUCT OR SERVICE. NOT APPROVED BY OR
            ASSOCIATED WITH MOJANG OR MICROSOFT.
        </p>
    </aside>
</div>

<RenderModal bind:this={modal} />

<style lang="scss">
    @use 'mixins';

    .gallery {
        @include mixins.section-column;

        padding-block: 2rem 4rem;
    }

    section + section {
        margin-top: 3rem;
    }

    h2 {
        display: flex;
        align-items: baseline;
        gap: 0.75rem;
        margin: 0 0 1.25rem;
        font-size: var(--text-3xl);
    }

    .count {
        color: var(--color-text-1);
        font-size: var(--text-base);
        font-weight: var(--font-weight-medium);
    }

    .grid {
        @include mixins.list-reset;

        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(100%, 16rem), 1fr));
        gap: 1rem;
    }

    .tile {
        position: relative;
        display: block;
        width: 100%;
        aspect-ratio: 16 / 9;
        padding: 0;
        border: 0;
        border-radius: var(--radius-xl);
        overflow: hidden;
        background-color: var(--color-surface-1);
        cursor: pointer;
        transition-property: transform, filter;

        &:not(.skeleton):hover,
        &:focus-visible {
            transform: translateY(-2px);
            filter: drop-shadow(
                0 0 0.5rem hsl(from var(--color-accent-1) h s l / 40%)
            );
        }

        &:focus-visible {
            outline-offset: 0.25rem;
        }

        img {
            width: 100%;
            height: 100%;
            object-fit: cover;
        }

        &.mature img {
            filter: blur(1.25rem);
        }
    }

    // Loading placeholders share the tile shape; the shimmer comes from .skeleton in app.scss
    .tile.skeleton {
        border-radius: var(--radius-xl);
        cursor: default;
    }

    .caption {
        position: absolute;
        inset: auto 0 0;
        padding: 1.5rem 0.75rem 0.5rem;
        color: var(--color-text-0);
        font-family: var(--font-heading), sans-serif;
        font-size: var(--text-sm);
        font-weight: var(--font-weight-semibold);
        text-align: start;
        background: linear-gradient(to top, hsl(0 0% 0% / 75%), transparent);
    }

    .message {
        margin: 0;
        color: var(--color-text-1);

        .button {
            margin-inline-start: 0.75rem;
        }
    }

    .notice {
        margin-top: 4rem;
        padding-top: 1.5rem;
        border-top: 1px solid hsl(from var(--color-accent-0) h s l / 20%);
        color: var(--color-text-1);
        font-size: var(--text-sm);

        h2 {
            margin-bottom: 0.5rem;
            font-size: var(--text-lg);
        }

        p {
            margin: 0 0 0.75rem;
        }
    }
</style>
