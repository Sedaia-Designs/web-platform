<script lang="ts">
    import type { Snippet } from 'svelte';

    // Glass panel shared by product page sections: title column beside the content on wide screens.
    let {
        id,
        title,
        lead,
        children,
    }: {
        id: string;
        title: string;
        /** Short text under the title, e.g. a tagline */
        lead?: Snippet;
        children: Snippet;
    } = $props();
</script>

<section {id} class="product-section" aria-labelledby="{id}-title">
    <div class="intro">
        <h2 id="{id}-title">{title}</h2>
        {#if lead}
            <div class="lead">{@render lead()}</div>
        {/if}
    </div>
    <div class="content">
        {@render children()}
    </div>
</section>

<style lang="scss">
    @use 'mixins';

    .product-section {
        @include mixins.glass-panel;

        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: 1.5rem;
        margin-block: 1.5rem;
        scroll-margin-top: 5rem;
    }

    h2 {
        @include mixins.section-heading;
    }

    .lead {
        margin-top: 1rem;
        color: var(--color-text-1);

        :global(p) {
            margin: 0;
        }
    }

    // Paragraphs passed in as children are styled here so every section reads the same
    .content {
        color: var(--color-text-1);

        :global(p) {
            margin: 0 0 0.75rem;
        }

        > :global(:last-child) {
            margin-bottom: 0;
        }
    }

    @media (width >= 48rem) {
        .product-section {
            grid-template-columns: minmax(0, 16rem) minmax(0, 1fr);
            gap: 3rem;
        }
    }
</style>
