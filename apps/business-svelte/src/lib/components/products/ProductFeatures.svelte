<script lang="ts">
    import ProductSection from './ProductSection.svelte';
    import type { ProductContent } from '#lib/content/products/index.ts';

    // Key Features panel: the tagline under the title beside a numbered list of features.
    let {
        features,
        tagline,
    }: { features: ProductContent['features']; tagline?: string } = $props();
</script>

{#if features.length}
    <ProductSection id="key-features" title="Key Features">
        {#snippet lead()}
            {#if tagline}<p>{tagline}</p>{/if}
        {/snippet}

        <ol class="list">
            {#each features as feature, i (feature.title)}
                <li class="feature">
                    <span class="index" aria-hidden="true"
                        >{String(i + 1).padStart(2, '0')}</span
                    >
                    <div>
                        <h3>{feature.title}</h3>
                        <p>{feature.description}</p>
                    </div>
                </li>
            {/each}
        </ol>
    </ProductSection>
{/if}

<style lang="scss">
    @use 'mixins';

    .list {
        @include mixins.list-reset;

        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr));
        gap: 0 2rem;
    }

    .feature {
        display: flex;
        gap: 1rem;
        padding-block: 1.25rem;
        border-top: 1px solid hsl(from var(--color-accent-0) h s l / 20%);

        h3 {
            margin: 0 0 0.35rem;
            color: var(--color-text-0);
            font-size: var(--text-lg);
            font-weight: var(--font-weight-semibold);
        }

        p {
            margin: 0;
        }
    }

    .index {
        flex: none;
        min-width: 2ch;
        color: var(--color-accent-0);
        font-size: var(--text-sm);
        font-weight: var(--font-weight-bold);
        font-variant-numeric: tabular-nums;
        line-height: calc(var(--text-lg) * 1.5);
        letter-spacing: var(--tracking-wide, 0.05em);
    }
</style>
