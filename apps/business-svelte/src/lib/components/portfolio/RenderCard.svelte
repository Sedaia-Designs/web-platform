<script lang="ts">
    // A render from the API catalog on the portfolio: its name, preview, and description. Selecting
    // the preview calls `onopen`, which shows the shared RenderModal. Ported from
    // apps/portfolio/src/components/sections/parts/render-card.tsx.
    import {
        renderAssetPath,
        type RenderCatalogEntry,
    } from '#lib/api/renders.ts';

    let { render, onopen }: { render: RenderCatalogEntry; onopen: () => void } =
        $props();
</script>

<article class="render-card">
    <h3>{render.displayName}</h3>
    <figure>
        <button
            type="button"
            class="preview"
            aria-label={`View ${render.displayName} full size`}
            onclick={onopen}
        >
            <img
                src={renderAssetPath(render, 'preview.webp')}
                srcset="{renderAssetPath(
                    render,
                    'thumbnail.webp',
                )} 320w, {renderAssetPath(render, 'preview.webp')} 1920w"
                sizes="(width < 64rem) calc(100vw - 4rem), 60rem"
                alt=""
                loading="lazy"
            />
        </button>
        {#if render.description}
            <figcaption>{render.description}</figcaption>
        {/if}
    </figure>
</article>

<style lang="scss">
    .render-card {
        margin-block: 1rem;
        padding: 1rem;
        border-radius: 1rem;
        background-color: var(--portfolio-surface-2);
        box-shadow: var(--shadow-lg);

        h3 {
            margin-top: 0;
        }
    }

    figure {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
        margin: 0;
    }

    .preview {
        display: block;
        width: 100%;
        padding: 0;
        border: 2px solid var(--portfolio-line);
        border-radius: 0.75rem;
        overflow: hidden;
        background-color: var(--portfolio-surface-1);
        cursor: zoom-in;
        transition-property: transform, box-shadow;

        &:hover {
            transform: scale(1.01);
            box-shadow: 0 0 10px var(--portfolio-line);
        }

        &:focus-visible {
            outline: 3px solid var(--portfolio-accent);
            outline-offset: 4px;
        }

        img {
            display: block;
            width: 100%;
            height: auto;
            aspect-ratio: 16 / 9;
            object-fit: cover;
        }
    }

    figcaption {
        font-size: 0.95rem;
    }
</style>
