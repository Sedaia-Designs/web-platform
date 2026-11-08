<script lang="ts">
    // Layout of a legal page (terms, privacy policy): a page header above a readable text column.
    // Children supply the `<section>`s; headings and paragraphs inside them are styled here.
    import type { Snippet } from 'svelte';
    import PageHeader from './PageHeader.svelte';
    import { PageMeta } from '@sedaia/ui-svelte';

    let {
        title,
        description,
        updated,
        children,
    }: {
        title: string;
        /** Meta description of the page */
        description: string;
        /** Display date the document was last updated */
        updated?: string;
        children: Snippet;
    } = $props();
</script>

<PageMeta {title} {description} />

<PageHeader
    eyebrow="Legal"
    {title}
    description={updated ? `Last updated: ${updated}` : undefined}
    image="/images/headers/about-preview.avif"
    credit="Birthday Overlook"
/>

<article class="legal-document">
    {@render children()}
</article>

<style lang="scss">
    @use 'mixins';

    .legal-document {
        @include mixins.section-column(var(--container-3xl));

        padding-block: 2.5rem 4rem;
        color: var(--color-text-1);

        :global(section + section) {
            margin-top: 2.5rem;
        }

        :global(h2) {
            margin: 0 0 1rem;
            color: var(--color-text-0);
            font-size: var(--text-2xl);
        }

        :global(p) {
            margin: 0 0 1rem;
        }

        // The Minecraft disclaimer is set in capitals; keep it legible
        :global(.disclaimer) {
            font-size: var(--text-sm);
            letter-spacing: var(--tracking-wide, 0.025em);
        }
    }
</style>
