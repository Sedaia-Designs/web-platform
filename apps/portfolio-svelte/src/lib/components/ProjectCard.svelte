<script lang="ts">
    // A software project on the portfolio: its title, links, and the description passed as
    // children. Ported from apps/portfolio/src/components/sections/backup-software-projects-article.tsx.
    import type { Snippet } from 'svelte';
    import LinkRow, { type RowLink } from './LinkRow.svelte';

    let {
        title,
        links,
        children,
    }: { title: string; links: readonly RowLink[]; children: Snippet } =
        $props();
</script>

<article class="project-card">
    <h3>{title}</h3>
    <LinkRow {links} label={`${title} links`} />
    {@render children()}
</article>

<style lang="scss">
    .project-card {
        margin-block: 1rem;
        padding: 1rem;
        border-radius: 1rem;
        background-color: var(--portfolio-surface-2);
        box-shadow: var(--shadow-lg);

        h3 {
            margin-top: 0;
        }
    }
</style>
