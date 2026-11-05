<script lang="ts">
    import { onMount } from 'svelte';
    import Anchor from '#lib/components/routing/Anchor.svelte';
    import {
        getLatestRenders,
        renderAssetPath,
        renderImagePath,
        type RenderCatalog,
        type RenderCatalogEntry,
    } from '#lib/api/renders.ts';

    const RENDER_COUNT = 5;

    // The page is prerendered, so the catalog is fetched in the browser only
    let renders = $state<Promise<RenderCatalog>>();
    let selected = $state<RenderCatalogEntry | null>(null);
    let dialog = $state<HTMLDialogElement>();

    onMount(() => {
        renders = getLatestRenders(RENDER_COUNT);
    });

    /** Reorders newest-first renders so the newest sits in the middle and older ones fan outwards. */
    function centerOut<T>(items: T[]): T[] {
        const left: T[] = [];
        const right: T[] = [];
        items.forEach((item, i) => (i % 2 === 0 ? right : left).push(item));
        return [...left.reverse(), ...right];
    }

    function open(render: RenderCatalogEntry) {
        selected = render;
        dialog?.showModal();
    }
</script>

<div class="strip">
    {#if renders}
        {#await renders}
            {#each { length: RENDER_COUNT } as _, i (i)}
                <div class="tile placeholder" aria-hidden="true"></div>
            {/each}
        {:then list}
            {#each centerOut(list) as render (render.slug)}
                <button class="tile" type="button" onclick={() => open(render)}>
                    <!-- thumbnail.webp is 320px wide, too small for the larger tiles -->
                    <img
                        src={renderAssetPath(render, 'preview.webp')}
                        alt=""
                        loading="lazy"
                    />
                    <span class="caption">{render.displayName}</span>
                </button>
            {:else}
                <p>No renders have been published yet.</p>
            {/each}
        {:catch}
            <p role="alert">Renders could not be loaded.</p>
        {/await}
    {:else}
        {#each { length: RENDER_COUNT } as _, i (i)}
            <div class="tile placeholder" aria-hidden="true"></div>
        {/each}
    {/if}
</div>

<dialog
    bind:this={dialog}
    class="render-modal"
    aria-labelledby="render-modal-title"
    onclose={() => (selected = null)}
    onclick={(event) => {
        // Clicking the backdrop (the dialog element itself) closes the modal
        if (event.target === dialog) dialog?.close();
    }}
>
    {#if selected}
        <img
            src={renderAssetPath(selected, 'preview.webp')}
            alt={selected.displayName}
        />
        <div class="info">
            <h3 id="render-modal-title">{selected.displayName}</h3>
            <p>{selected.description}</p>
            <div class="actions">
                <Anchor href={renderImagePath(selected)} download emboss>
                    Download {selected.displayName}
                </Anchor>
                <button
                    class="button"
                    type="button"
                    onclick={() => dialog?.close()}>Close</button
                >
            </div>
        </div>
    {/if}
</dialog>

<style lang="scss">
    @use 'mixins';

    // Full-bleed row: the middle render is largest, the outer ones shrink and dim
    .strip {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 1rem;
        overflow: hidden;
        padding-block: 1.5rem;
    }

    .tile {
        position: relative;
        flex: 0 0 18.75rem;
        height: 18.75rem;
        padding: 0;
        border: 0;
        border-radius: var(--radius-2xl);
        overflow: hidden;
        background-color: var(--color-surface-1);
        cursor: pointer;
        opacity: 0.6;
        transition-property: opacity, transform;

        &:nth-child(2),
        &:nth-child(4) {
            height: 22.5rem;
            opacity: 0.85;
        }

        &:nth-child(3) {
            flex-basis: 26.25rem;
            height: 26.25rem;
            opacity: 1;
            box-shadow: 0 0 1.5rem hsl(from var(--color-accent-1) h s l / 30%);
        }

        &:not(.placeholder):hover,
        &:focus-visible {
            opacity: 1;
            transform: translateY(-0.25rem);
        }

        &:focus-visible {
            outline: 0.125rem solid var(--color-accent-0);
            outline-offset: 0.25rem;
        }

        img {
            width: 100%;
            height: 100%;
            object-fit: cover;
        }
    }

    .placeholder {
        cursor: default;
    }

    .caption {
        position: absolute;
        inset: auto 0 0;
        padding: 2rem 1rem 0.75rem;
        color: var(--color-text-0);
        font-family: var(--font-heading), sans-serif;
        font-weight: var(--font-weight-semibold);
        text-align: start;
        background: linear-gradient(to top, hsl(0 0% 0% / 75%), transparent);
    }

    // Phones: a swipeable row of equal tiles instead of the fanned layout
    @media (width < 48rem) {
        .strip {
            justify-content: flex-start;
            overflow-x: auto;
            scroll-snap-type: x mandatory;
            padding-inline: 1rem;
        }

        .tile,
        .tile:nth-child(n) {
            flex-basis: min(80vw, 20rem);
            height: 16rem;
            opacity: 1;
            scroll-snap-align: center;
        }
    }

    .render-modal {
        width: min(100% - 2rem, var(--container-5xl));
        max-height: calc(100dvh - 2rem);
        padding: 0;
        border: 0;
        border-radius: var(--radius-2xl);
        color: var(--color-text-0);
        background-color: var(--color-surface-1);
        box-shadow: var(--shadow-2xl);

        &::backdrop {
            background: hsl(0 0% 0% / 85%);
        }

        img {
            display: block;
            width: 100%;
            max-height: 70dvh;
            object-fit: contain;
            background-color: var(--color-black);
        }
    }

    .info {
        padding: 1rem 1.5rem 1.5rem;

        h3 {
            margin: 0;
            color: var(--color-accent-0);
            font-size: var(--text-2xl);
        }
    }

    .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 0.75rem;
    }

    .button {
        @include mixins.glass-button;
    }
</style>
