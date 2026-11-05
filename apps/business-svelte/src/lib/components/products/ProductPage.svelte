<script lang="ts">
    import ProductHeader from '#lib/components/products/ProductHeader.svelte';
    import ProductDownloads from '#lib/components/products/ProductDownloads.svelte';
    import RichText from '#lib/components/products/RichText.svelte';
    import type { Product } from '#lib/content/products/index.ts';

    // Shared layout of every `/products/<category>/[slug]` page, populated from the product's JSON.
    let { product }: { product: Product } = $props();
</script>

<svelte:head>
    <title>{product.name} - Sedaia Designs</title>
    <meta name="description" content={product.description} />
</svelte:head>

<ProductHeader title={product.pageTitle} tagline={product.tagline} image={product.headerImage} />

<article>
    <section id="summary" aria-labelledby="summary-title">
        <h2 id="summary-title">{product.summary.heading}</h2>
        {#each product.summary.body as paragraph, i (i)}
            <p><RichText text={paragraph} /></p>
        {/each}
    </section>

    {#if product.features.length}
        <section id="key-features" aria-labelledby="features-title">
            <h2 id="features-title">Key Features</h2>
            <ul class="card-grid">
                {#each product.features as feature (feature.title)}
                    <li class="card">
                        <h3>{feature.title}</h3>
                        <p>{feature.description}</p>
                    </li>
                {/each}
            </ul>
        </section>
    {/if}

    <section id="getting-started" aria-labelledby="getting-started-title">
        <h2 id="getting-started-title">{product.gettingStarted.heading}</h2>
        {#each product.gettingStarted.body ?? [] as paragraph, i (i)}
            <p><RichText text={paragraph} /></p>
        {/each}
        {#if product.gettingStarted.steps?.length}
            <ol class="steps">
                {#each product.gettingStarted.steps as step, i (i)}
                    <li><RichText text={step} /></li>
                {/each}
            </ol>
        {/if}
    </section>

    {#if product.documentation.length}
        <section id="documentation" aria-labelledby="documentation-title">
            <h2 id="documentation-title">Documentation</h2>
            {#each product.documentation as paragraph, i (i)}
                <p><RichText text={paragraph} /></p>
            {/each}
        </section>
    {/if}

    {#if product.downloads}
        <section id="downloads" aria-labelledby="downloads-title">
            <h2 id="downloads-title">{product.downloads.heading}</h2>
            <ProductDownloads source={product.downloads.source} buildColumn={product.downloads.buildColumn} />
        </section>
    {/if}

    {#if product.issues}
        <section id="bug-reports" aria-labelledby="bug-reports-title">
            <h2 id="bug-reports-title">Feedback, Suggestions, or Issues?</h2>
            <p>Report or submit any feedback, feature suggestions, or issues to the repository.</p>
            <a class="issues" href={product.issues.href} target="_blank" rel="noopener noreferrer">
                {product.issues.label}<span aria-hidden="true"> ↗</span>
            </a>
        </section>
    {/if}
</article>

<style lang="scss">
    @use 'mixins';

    section {
        @include mixins.section-column(var(--container-5xl));
        padding-block: 1.25rem;

        &:first-child {
            padding-top: 2rem;
        }

        h2 {
            margin: 0 0 0.75rem;
            font-size: var(--text-3xl);
        }

        p {
            margin: 0 0 0.75rem;
            color: var(--color-text-1);
        }

        :global(a:not([class])) {
            color: var(--color-accent-0);
        }
    }

    .card-grid {
        list-style: none;
        margin: 0;
        padding: 0;
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
        gap: 1rem;
    }

    .card {
        padding: 1.25rem;
        border-radius: var(--radius-2xl);
        background-color: var(--color-surface-1);
        @include mixins.glass($outline-color: hsl(302 93% 78% / 25%), $gloss-color: hsl(302 100% 90% / 0.05));

        h3 {
            margin: 0 0 0.5rem;
            color: var(--color-accent-0);
            font-size: var(--text-xl);
        }

        p {
            margin: 0;
        }
    }

    .steps {
        margin: 0;
        padding-inline-start: 1.5rem;
        color: var(--color-text-1);

        li {
            padding-inline-start: 0.25rem;

            &::marker {
                color: var(--color-accent-0);
                font-weight: var(--font-weight-semibold);
            }
        }

        li + li {
            margin-top: 0.75rem;
        }

        :global(strong) {
            color: var(--color-text-0);
        }
    }

    #bug-reports {
        margin-block: 2rem 0;
        padding: 2rem;
        border-radius: var(--radius-2xl) var(--radius-2xl) 0 0;
        background-color: var(--color-surface-2);
        box-shadow: 0 0 10px hsl(0 0% 0% / 50%);

        p {
            margin-top: 0;
        }
    }

    .issues {
        @include mixins.glass-button;
    }

    @media (width < 48rem) {
        #bug-reports {
            width: 100%;
            border-radius: 0;
            padding-inline: 1rem;
        }
    }
</style>
