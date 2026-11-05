<script lang="ts">
    // The business site's chrome: the navbar, the page content, and the footer. Used by the `(site)`
    // route group layout and by the root error page, which renders outside every group.
    import type { Snippet } from 'svelte';
    import Navbar from '#lib/components/routing/navbar/Navbar.svelte';
    import Footer from '#lib/components/layout/Footer.svelte';

    let { children }: { children: Snippet } = $props();
</script>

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
