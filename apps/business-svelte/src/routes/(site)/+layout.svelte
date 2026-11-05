<script lang="ts">
    // Layout for the pages, adding the navbar and footer. The root +error.svelte sits outside this
    // group and adds them itself.
    import type { LayoutProps } from './$types';
    import SiteShell from '#lib/components/layout/SiteShell.svelte';

    let { children }: LayoutProps = $props();
</script>

<SiteShell>
    {@render children()}
</SiteShell>
