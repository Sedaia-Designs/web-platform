<script lang="ts">
    import '#lib/styles/app.scss';
    import logo from '#lib/assets/sedaia-logo.svg';
    import type { LayoutProps } from './$types';
    import Navbar from '#lib/components/routing/navbar/Navbar.svelte';
    import Footer from '#lib/components/layout/Footer.svelte';
    import { onMount } from 'svelte';
    import { dev } from '$app/env';
    // The generic entry, not `@vercel/analytics/sveltekit`: that one imports `$app/stores`, which
    // SvelteKit 3 removed. The injected script tracks client-side navigations itself.
    import { inject } from '@vercel/analytics';

    let { children }: LayoutProps = $props();

    // Production only: in development, inject() loads its debug script from
    // va.vercel-scripts.com, which the public asset rules do not allow.
    onMount(() => {
        if (!dev) inject({ mode: 'production' });
    });
</script>

<svelte:head>
    <!-- `sizes="any"` makes browsers that support SVG icons prefer the logo over the 16px ICO -->
    <link rel="icon" href="/favicon.ico" sizes="any" />
    <link rel="icon" href={logo} type="image/svg+xml" />
</svelte:head>

<Navbar />

<main>
    {@render children()}
</main>

<Footer />

<style lang="scss">
    main {
        // Keep content clear of the absolutely positioned navbar ribbon
        margin-top: var(--nav-ribbon-height);
    }
</style>
