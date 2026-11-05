<script lang="ts">
    // Layout for the business pages. The portfolio (`src/routes/portfolio`) sits outside this group
    // so it renders without the business navbar and footer.
    import type { LayoutProps } from './$types';
    import SiteShell from '#lib/components/layout/SiteShell.svelte';

    let { children }: LayoutProps = $props();
</script>

<SiteShell>
    {@render children()}
</SiteShell>
