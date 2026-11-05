<script lang="ts">
    // Error page for every route, including unknown URLs (404). It renders in the root layout, outside
    // the (site) group, so it adds the business chrome itself.
    import { page } from '$app/state';
    import Anchor from '#lib/components/routing/Anchor.svelte';
    import PageHeader from '#lib/components/layout/PageHeader.svelte';
    import SiteShell from '#lib/components/layout/SiteShell.svelte';

    const notFound = $derived(page.status === 404);
    const title = $derived(
        notFound ? 'Page not found' : 'Something went wrong',
    );
</script>

<svelte:head>
    <title>{title} - Sedaia Designs</title>
    <meta name="robots" content="noindex" />
</svelte:head>

<SiteShell>
    <PageHeader
        {title}
        description={`Error ${page.status}`}
        image="/images/headers/about-preview.avif"
    />

    <section class="error" aria-labelledby="error-title">
        <h2 id="error-title">
            {notFound
                ? "This page doesn't exist or has moved."
                : 'This page could not be loaded.'}
        </h2>
        {#if !notFound && page.error?.message}
            <p>{page.error.message}</p>
        {/if}
        <p>Try one of these instead:</p>
        <ul>
            <li>
                <Anchor class="primary" href="/">Go to the home page</Anchor>
            </li>
            <li><Anchor href="/products" emboss>Browse products</Anchor></li>
            <li><Anchor href="/contact" emboss>Contact me</Anchor></li>
        </ul>
    </section>
</SiteShell>

<style lang="scss">
    @use 'mixins';

    .error {
        @include mixins.section-column(var(--container-3xl));

        padding-block: 2.5rem 4rem;
        text-align: center;

        h2 {
            margin: 0 0 0.75rem;
            font-size: var(--text-3xl);
        }

        p {
            margin: 0 0 1rem;
            color: var(--color-text-1);
        }

        ul {
            @include mixins.list-reset;

            display: flex;
            flex-wrap: wrap;
            justify-content: center;
            gap: 0.75rem;
            margin-top: 1.5rem;
        }

        // Anchor renders the links, so they are reached with :global
        :global(.primary) {
            @include mixins.accent-button;
        }
    }
</style>
