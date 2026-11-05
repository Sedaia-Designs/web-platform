<script lang="ts" module>
    export interface RowLink {
        label: string;
        href: string;
    }
</script>

<script lang="ts">
    // A row of text links separated by vertical rules, used by the portfolio's project cards.
    import Anchor from '#lib/components/routing/Anchor.svelte';

    let { links, label }: { links: readonly RowLink[]; label: string } =
        $props();
</script>

<ul class="link-row" aria-label={label}>
    {#each links as link (link.href)}
        <li><Anchor href={link.href}>{link.label}</Anchor></li>
    {/each}
</ul>

<style lang="scss">
    @use 'mixins';

    .link-row {
        @include mixins.list-reset;

        display: flex;
        flex-wrap: wrap;
        row-gap: 0.25rem;
        margin-bottom: 1rem;

        li {
            padding-inline: 1rem;
            border-right: 2px solid var(--portfolio-line);

            &:first-child {
                padding-left: 0;
            }

            &:last-child {
                border-right: 0;
            }
        }
    }
</style>
