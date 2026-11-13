<script lang="ts">
    import { Anchor } from '@sedaia/ui/svelte';
    import { cdnUrl } from '@sedaia/ui';
    import type { Product } from '#lib/content/products/index.ts';

    // Full-bleed product header: the featured image dimmed behind the title, intro, and actions.
    let { product }: { product: Product } = $props();
</script>

<header class="product-header">
    <img
        class="backdrop"
        src={cdnUrl(product.headerImage.src)}
        alt=""
        fetchpriority="high"
    />
    <div class="content">
        <div class="intro">
            <p class="eyebrow">{product.kind}</p>
            <h1>{product.pageTitle}</h1>
            <p class="description">{product.description}</p>
            {#if product.downloads || product.repository}
                <div class="actions">
                    {#if product.downloads}
                        <Anchor class="primary" href="#downloads"
                            >Download</Anchor
                        >
                    {/if}
                    {#if product.repository}
                        <Anchor
                            class="secondary"
                            href={product.repository}
                            emboss
                        >
                            Repository<span aria-hidden="true"> ↗</span>
                        </Anchor>
                    {/if}
                </div>
            {/if}
        </div>
        <p class="credit">
            Pictured: <span>{product.headerImage.credit}</span>
        </p>
    </div>
</header>

<style lang="scss">
    @use 'mixins';

    .product-header {
        position: relative;
        display: flex;
        align-items: flex-end;
        min-height: min(85svh, 30rem);
        overflow: hidden;

        // Fade the render into the page background so the next section continues from it
        &::after {
            content: '';
            position: absolute;
            inset: 0;
            background: linear-gradient(
                to top,
                var(--color-surface-0) 0%,
                hsl(from var(--color-surface-0) h s l / 85%) 10%,
                hsl(from var(--color-surface-0) h s l / 20%) 25%,
                transparent 100%
            );
        }
    }

    .backdrop {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        object-fit: cover;
        filter: brightness(35%);
    }

    .content {
        @include mixins.section-column;

        position: relative;
        z-index: 1;
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        justify-content: space-between;
        gap: 2rem;
        padding-block: 3rem 4.5rem;
    }

    .intro {
        max-width: 45rem;
    }

    .eyebrow {
        margin: 0 0 0.75rem;
        font-weight: var(--font-weight-bold);

        &::after {
            display: block;
            content: '';
            width: 4rem;
            height: 0.15rem;
            margin-block: 0.5rem;
            background-color: var(--color-accent-0);
            inset: 0;
        }
    }

    h1 {
        margin: 0;
        font-size: clamp(var(--text-2xl), 4vw, var(--text-5xl));
        font-weight: var(--font-weight-extrabold);
        line-height: 1;
        letter-spacing: var(--tracking-tight);
    }

    .description {
        margin: 1.25rem 0 0;
        max-width: 35rem;
        color: var(--color-text-1);
        font-size: var(--text-lg);
    }

    .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 0.75rem;
        margin-top: 1.75rem;
    }

    // The action links are rendered by Anchor, so they are reached with :global
    .actions :global(.primary) {
        @include mixins.accent-button;
    }

    .actions :global(.secondary) {
        min-height: 3rem;
        padding-inline: 1.5rem;
        backdrop-filter: blur(4px);
    }

    .credit {
        margin: 0;
        color: var(--color-zinc-400);
        font-size: var(--text-sm);

        span {
            color: var(--color-text-1);
        }
    }
</style>
