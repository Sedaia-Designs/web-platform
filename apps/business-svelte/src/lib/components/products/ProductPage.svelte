<script lang="ts">
    import Anchor from '#lib/components/routing/Anchor.svelte';
    import ProductDownloads from './ProductDownloads.svelte';
    import ProductFeatures from './ProductFeatures.svelte';
    import ProductHeader from './ProductHeader.svelte';
    import ProductSection from './ProductSection.svelte';
    import RichText from './RichText.svelte';
    import PageMeta from '#lib/components/layout/PageMeta.svelte';
    import type { Product } from '#lib/content/products/index.ts';

    // Shared layout of every `/products/<category>/[slug]` page, populated from the product's JSON.
    let { product }: { product: Product } = $props();
</script>

<!-- The header images are AVIF, which link previews don't show, so the shared image is used -->
<PageMeta title={product.name} description={product.description} />

<ProductHeader {product} />

<article>
    <ProductSection id="summary" title={product.summary.heading}>
        {#each product.summary.body as paragraph, i (i)}
            <p><RichText text={paragraph} /></p>
        {/each}
    </ProductSection>

    <ProductFeatures features={product.features} tagline={product.tagline} />

    {#if product.downloads}
        <ProductDownloads downloads={product.downloads} />
    {/if}

    <ProductSection id="getting-started" title={product.gettingStarted.heading}>
        {#each product.gettingStarted.body ?? [] as paragraph, i (i)}
            <p><RichText text={paragraph} /></p>
        {/each}
        {#if product.gettingStarted.steps?.length}
            <ol class="steps">
                {#each product.gettingStarted.steps as step, i (i)}
                    <li>
                        <span class="index" aria-hidden="true"
                            >{String(i + 1).padStart(2, '0')}</span
                        >
                        <span><RichText text={step} /></span>
                    </li>
                {/each}
            </ol>
        {/if}
    </ProductSection>

    {#if product.documentation.length}
        <ProductSection id="documentation" title="Documentation">
            {#each product.documentation as paragraph, i (i)}
                <p><RichText text={paragraph} /></p>
            {/each}
        </ProductSection>
    {/if}

    {#if product.issues}
        <ProductSection
            id="bug-reports"
            title="Feedback, Suggestions, or Issues?"
        >
            <p>
                Report or submit any feedback, feature suggestions, or issues to
                the repository.
            </p>
            <Anchor href={product.issues.href} emboss>
                {product.issues.label}<span aria-hidden="true"> ↗</span>
            </Anchor>
        </ProductSection>
    {/if}
</article>

<style lang="scss">
    @use 'mixins';

    article {
        padding-block: 0.5rem 3rem;
    }

    // Numbered like the Key Features list so the two read as one system
    .steps {
        @include mixins.list-reset;

        li {
            display: flex;
            gap: 1rem;
            padding-block: 1rem;
            border-top: 1px solid hsl(from var(--color-accent-0) h s l / 20%);

            &:first-child {
                padding-top: 0;
                border-top: 0;
            }

            &:last-child {
                padding-bottom: 0;
            }
        }

        :global(strong) {
            color: var(--color-text-0);
        }
    }

    // Keep a body paragraph above the steps from touching the first one
    :global(p) + .steps {
        margin-top: 1rem;
    }

    .index {
        flex: none;
        min-width: 2ch;
        color: var(--color-accent-0);
        font-size: var(--text-sm);
        font-weight: var(--font-weight-bold);
        font-variant-numeric: tabular-nums;
        line-height: 1.5rem;
        letter-spacing: var(--tracking-wide, 0.05em);
    }
</style>
