<script lang="ts">
    import '@sedaia/ui/styles/app.scss';
    import { Navbar } from '@sedaia/ui/svelte';
    import { sedaiaLogo as logo } from '@sedaia/ui';
    import Footer from '#lib/components/layout/Footer.svelte';
    import type { LayoutProps } from './$types';

    let { children }: LayoutProps = $props();
</script>

<svelte:head>
    <!-- `sizes="any"` makes browsers that support SVG icons prefer the logo over the 16px ICO -->
    <link rel="icon" href="/favicon.ico" sizes="any" />
    <link rel="icon" href={logo} type="image/svg+xml" />
</svelte:head>

<!-- Every page, including +error.svelte, renders inside the navbar and footer -->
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
