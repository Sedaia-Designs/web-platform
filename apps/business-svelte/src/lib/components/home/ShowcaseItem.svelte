<script lang="ts">
    import Anchor from '#lib/components/routing/Anchor.svelte';
    import type { Snippet } from 'svelte';

    let {
        title,
        image,
        href,
        onaction,
        actionLabel,
        children,
    }: {
        title: string;
        /** Root-relative background image path */
        image: string;
        /** Link target; takes precedence over `onaction` */
        href?: string;
        onaction?: () => void;
        actionLabel?: string;
        children?: Snippet;
    } = $props();
</script>

<article class="showcase-item" style:background-image={`url(${image})`}>
    <div class="content">
        <div class="heading">
            <h3>{title}</h3>
            {#if href}
                <Anchor {href} emboss>{actionLabel ?? 'View Project'}</Anchor>
            {:else if onaction}
                <button class="action" type="button" onclick={onaction}>
                    {actionLabel ?? 'View Image'}
                </button>
            {/if}
        </div>
        {#if children}
            <div class="description">
                {@render children()}
            </div>
        {/if}
    </div>
</article>

<style lang="scss">
    @use 'mixins';

    .showcase-item {
        border-radius: var(--radius-2xl);
        background-color: var(--color-surface-1);
        background-size: cover;
        background-position: center;
        overflow: hidden;
    }

    .content {
        height: 100%;
        min-height: 25rem;
        background-color: hsl(0 0% 0% / 50%);
        @include mixins.glass($blur: 1px);
    }

    .heading {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
        padding: 1rem;
        background-color: hsl(0 0% 0% / 50%);

        h3 {
            margin: 0;
            color: var(--color-accent-0);
            font-size: var(--text-2xl);
        }
    }

    .action {
        @include mixins.glass-button;
    }

    .description {
        padding: 1rem;

        :global(p) {
            margin-top: 0;
        }

        :global(ul) {
            margin-bottom: 0;
            padding-inline-start: 1.25rem;
        }
    }

    // Phones: compact cards with just the title and action
    @media (width < 30rem) {
        .content {
            min-height: 0;
        }

        .description {
            display: none;
        }
    }
</style>
