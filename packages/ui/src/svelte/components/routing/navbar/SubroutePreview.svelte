<script lang="ts">
    import type { PreviewContent } from '#lib/svelte/components/routing/navbar/subroutes.ts';
    import { cdnUrl } from '#lib/cdn.ts';

    let { preview }: { preview: PreviewContent } = $props();
</script>

<div class="subroute-preview">
    <h3
        class={[
            'header',
            { 'image-header': preview.headerImage !== undefined },
        ]}
    >
        {#if preview.headerImage}
            <img src={cdnUrl(preview.headerImage.src)} alt={preview.title} />
        {:else}
            {preview.title}
        {/if}
    </h3>
    <p class="content">{preview.body}</p>
    {#if preview.image}
        <img
            class="image"
            src={cdnUrl(preview.image.src)}
            alt={preview.image.alt}
        />
    {/if}
</div>

<style lang="scss">
    // Container queries below use the `subrouter` container declared in Subrouter.svelte

    // One left-aligned column: header, body text, then the image
    .subroute-preview {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 0.75rem;
        text-align: left;
    }

    .header {
        margin: 0;
        font-size: clamp(var(--text-xl), 5cqi, var(--text-3xl));
        line-height: 1.2;
        text-wrap: balance;

        &.image-header {
            height: 5rem;
            max-width: 100%;

            img {
                display: block;
                height: 100%;
                max-width: 100%;
                object-fit: contain;
                object-position: left center;
            }
        }
    }

    .content {
        margin: 0;
        max-width: 60ch;
    }

    .image {
        display: block;
        width: 100%;
        aspect-ratio: 16 / 9;
        max-height: 16rem;
        object-fit: cover;
        border-radius: var(--radius-2xl);
    }

    @container subrouter (width < 48rem) {
        .header.image-header {
            height: 3.5rem;
        }

        .image {
            max-height: 12rem;
        }
    }

    // Phones: drop the large image so the panel stays short
    @container subrouter (width < 30rem) {
        .image {
            display: none;
        }
    }
</style>
