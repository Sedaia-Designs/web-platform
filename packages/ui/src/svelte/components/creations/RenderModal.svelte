<script lang="ts">
    // Full-image dialog for a render: the preview, its name and description, and a download link.
    // Open it with `bind:this` and `modal.open(render)`.
    import Anchor from '#lib/svelte/components/routing/Anchor.svelte';
    import {
        renderAssetUrl,
        renderImageUrl,
        type RenderCatalogEntry,
    } from '#lib/api/renders.ts';

    let selected = $state<RenderCatalogEntry | null>(null);
    let dialog = $state<HTMLDialogElement>();

    export function open(render: RenderCatalogEntry) {
        selected = render;
        dialog?.showModal();
    }
</script>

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
            src={renderAssetUrl(selected, 'preview.webp')}
            alt={selected.displayName}
        />
        <div class="info">
            <h3 id="render-modal-title">{selected.displayName}</h3>
            <p>{selected.description}</p>
            <div class="actions">
                <Anchor href={renderImageUrl(selected)} download emboss>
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
</style>
