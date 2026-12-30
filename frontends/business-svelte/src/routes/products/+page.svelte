<script lang="ts">
    import { Anchor, PageMeta } from '@sedaia/ui/svelte';
    import { cdnUrl } from '@sedaia/ui';
    import { onMount } from 'svelte';
    import { getDownloadCatalog } from '#lib/api/products.ts';
    import { products } from '#lib/content/products/index.ts';
    import PageHeader from '#lib/components/layout/PageHeader.svelte';

    interface ProductUpdate {
        product: string;
        channel: string;
        version: string;
        date: string;
        timestamp: number;
        href: string;
    }

    const UPDATE_COUNT = 5;

    // The page is prerendered, so release catalogs are fetched in the browser only
    let updates = $state<Promise<ProductUpdate[]>>();

    async function loadUpdates(): Promise<ProductUpdate[]> {
        const withDownloads = products.filter((product) => product.downloads);
        const results = await Promise.allSettled(
            withDownloads.map((product) =>
                getDownloadCatalog(product.downloads!.source, {
                    prefixedVersions: product.downloads!.prefixedVersions,
                }),
            ),
        );
        if (results.every((result) => result.status === 'rejected')) {
            throw new Error('No release catalogs could be loaded');
        }

        const entries: ProductUpdate[] = [];
        results.forEach((result, i) => {
            if (result.status !== 'fulfilled') return;
            const product = withDownloads[i];
            for (const channel of result.value.channels) {
                for (const release of channel.releases) {
                    const timestamp = release.date
                        ? Date.parse(release.date)
                        : NaN;
                    if (Number.isNaN(timestamp)) continue;
                    const query = new URLSearchParams({
                        branch: channel.key,
                        version: release.version,
                    });
                    entries.push({
                        product: product.name,
                        channel: channel.label,
                        version: release.version,
                        date: release.date!,
                        timestamp,
                        href: `${product.href}?${query}#downloads`,
                    });
                }
            }
        });
        return entries
            .sort((left, right) => right.timestamp - left.timestamp)
            .slice(0, UPDATE_COUNT);
    }

    onMount(() => {
        updates = loadUpdates();
    });
</script>

<PageMeta
    title="Products"
    description="Tools and assets for Blender creators and developers."
/>

<PageHeader
    eyebrow="Sedaia Designs"
    title="Products"
    description="Tools and assets for Blender creators and developers."
    image="/creations/2025/renders/birthday-overlook/preview.webp"
    credit="Birthday Overlook"
/>

<section aria-labelledby="products-title">
    <h2 id="products-title">Explore products</h2>
    <p class="lead">Find project details, documentation, and downloads.</p>
    <ul class="product-grid">
        {#each products as product (product.href)}
            <li>
                <Anchor class="product-card" href={product.href}>
                    <img
                        src={cdnUrl(product.headerImage.src)}
                        alt=""
                        loading="lazy"
                    />
                    <span class="card-content">
                        <span class="eyebrow">{product.kind}</span>
                        <span class="name">{product.name}</span>
                        <span class="description">{product.description}</span>
                        <span class="more"
                            >Explore product <span aria-hidden="true">→</span
                            ></span
                        >
                    </span>
                </Anchor>
            </li>
        {/each}
    </ul>
</section>

<section aria-labelledby="updates-title">
    <h2 id="updates-title">Latest updates</h2>
    <p class="lead">Recent releases from the project catalogs.</p>
    {#if updates}
        {#await updates}
            <p role="status">Loading updates…</p>
        {:then list}
            <ul class="updates">
                {#each list as update (update.href)}
                    <li>
                        <Anchor href={update.href}>
                            <span>
                                <strong>{update.product}</strong>
                                <span class="detail"
                                    >{update.channel} · {update.version}</span
                                >
                            </span>
                            <time
                                datetime={new Date(update.timestamp)
                                    .toISOString()
                                    .slice(0, 10)}
                            >
                                {update.date}
                            </time>
                        </Anchor>
                    </li>
                {:else}
                    <li class="empty">No dated updates are available yet.</li>
                {/each}
            </ul>
        {:catch}
            <p role="alert">
                Updates are unavailable right now. Visit a product page to check
                its releases.
            </p>
        {/await}
    {:else}
        <p role="status">Loading updates…</p>
    {/if}
</section>

<style lang="scss">
    @use 'mixins';

    section {
        @include mixins.section-column;
        padding-block: 2.5rem;

        h2 {
            margin: 0 0 0.5rem;
            font-size: var(--text-3xl);
        }
    }

    .product-grid {
        @include mixins.list-reset;
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(100%, 22rem), 1fr));
        gap: 1.5rem;
    }

    // Anchor renders the cards and update rows, so they are reached with :global
    .product-grid :global(.product-card) {
        display: flex;
        flex-direction: column;
        height: 100%;
        overflow: hidden;
        color: var(--color-text-0);
        text-decoration: none;
        @include mixins.glass-card($interactive: true);
    }

    // Scoped selectors can't follow :global(.product-card), so card images are styled from the grid
    .product-grid img {
        display: block;
        width: 100%;
        aspect-ratio: 16 / 9;
        object-fit: cover;
    }

    .card-content {
        display: flex;
        flex-direction: column;
        flex: 1;
        gap: 0.5rem;
        padding: 1.5rem;
    }

    .name {
        font-size: var(--text-2xl);
        font-weight: var(--font-weight-semibold);
    }

    .description {
        flex: 1;
        color: var(--color-text-1);
    }

    .more {
        margin-top: 0.5rem;
        color: var(--color-accent-0);
        font-weight: var(--font-weight-bold);
    }

    .updates {
        @include mixins.list-reset;

        li + li {
            border-top: 1px solid var(--color-surface-2);
        }

        :global(.link) {
            display: flex;
            justify-content: space-between;
            gap: 1rem;
            padding: 1rem;
            border-radius: var(--radius-lg);
            color: var(--color-text-0);
            text-decoration: none;
            transition-property: background-color;

            &:hover,
            &:focus-visible {
                background-color: var(--color-surface-1);
            }
        }

        .detail {
            display: block;
            color: var(--color-text-1);
        }

        time {
            color: var(--color-text-1);
            white-space: nowrap;
        }

        .empty {
            padding: 1rem 0;
            color: var(--color-text-1);
        }
    }

    @media (width < 40rem) {
        .updates :global(.link) {
            flex-direction: column;
            gap: 0.25rem;
        }
    }
</style>
