<script lang="ts">
    import '#lib/styles/app.scss';
    import favicon from '#lib/assets/favicon.svg';
    import type { LayoutProps } from './$types';
    import Navbar from "#lib/components/routing/navbar/Navbar.svelte";

    let { children }: LayoutProps = $props();

    export const prerender = true
</script>

<svelte:head>
    <link rel="icon" href={favicon} />
</svelte:head>

<Navbar />

{@render children()}
