<script lang="ts">
    // Full-image dialog for a render: the preview, its name and description, and a download link.
    // Open it with `bind:this` and `modal.open(render)`. A mature render stays blurred behind a notice
    // until the visitor chooses to show it; the choice lasts until the modal closes.
    import Anchor from '#lib/svelte/components/routing/Anchor.svelte';
    import {
        renderAssetUrl,
        renderImageUrl,
        type RenderCatalogEntry,
    } from '#lib/api/renders.ts';

    let selected = $state<RenderCatalogEntry | null>(null);
    let revealed = $state(false);
    let dialog = $state<HTMLDialogElement>();

    const hidden = $derived(selected?.mature === true && !revealed);

    export function open(render: RenderCatalogEntry) {
        selected = render;
        revealed = false;
        dialog?.showModal();
    }
</script>

<dialog
    bind:this={dialog}
    class="render-modal"
    aria-labelledby="render-modal-title"
    onclose={() => {
        selected = null;
        revealed = false;
    }}
    onclick={(event) => {
        // Clicking the backdrop (the dialog element itself) closes the modal
        if (event.target === dialog) dialog?.close();
    }}
>
    {#if selected}
        <div class="preview" class:hidden>
            <img
                src={renderAssetUrl(selected, 'preview.webp')}
                alt={hidden ? '' : selected.imageAlt}
                width={selected.imageWidth}
                height={selected.imageHeight}
            />
            {#if hidden}
                <div class="mature-notice">
                    <p>This render contains mature content.</p>
                    <button
                        class="button"
                        type="button"
                        onclick={() => (revealed = true)}>Show image</button
                    >
                </div>
            {/if}
        </div>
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
            height: auto;
            max-height: 70dvh;
            object-fit: contain;
            background-color: var(--color-black);
        }
    }

    .preview {
        position: relative;
        overflow: hidden;

        &.hidden img {
            filter: blur(2rem);
        }
    }

    .mature-notice {
        position: absolute;
        inset: 0;
        display: grid;
        place-content: center;
        justify-items: center;
        gap: 0.75rem;
        padding: 1rem;
        text-align: center;
        background: hsl(0 0% 0% / 50%);

        p {
            margin: 0;
            font-weight: var(--font-weight-semibold);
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
