<script lang="ts">
    // Standard page header: a title card over a full-width background render.
    import { cdnUrl } from '@sedaia/ui-svelte';

    let {
        title,
        description,
        image,
    }: {
        title: string;
        description?: string;
        /** Root-relative CDN path of the background image */
        image: string;
    } = $props();
</script>

<header class="page-header">
    <!-- An <img> rather than a CSS background, so the preload scanner finds it early -->
    <img class="backdrop" src={cdnUrl(image)} alt="" fetchpriority="high" />
    <div class="content">
        <h1>{title}</h1>
        {#if description}
            <p>{description}</p>
        {/if}
    </div>
</header>

<style lang="scss">
    @use 'mixins';

    .page-header {
        position: relative;
        isolation: isolate;
        display: grid;
        place-items: center;
        padding: 6rem 1rem 7rem;
        // Fade the image into the page background
        mask-image: linear-gradient(
            to top,
            transparent 0,
            black 4rem,
            black 100%
        );
    }

    .backdrop {
        position: absolute;
        z-index: -1;
        inset: 0;
        width: 100%;
        height: 100%;
        object-fit: cover;
    }

    .content {
        max-width: var(--container-2xl);
        padding: 2rem;
        text-align: center;
        border-radius: var(--radius-2xl);
        background-color: hsl(from var(--color-surface-0) h s l / 75%);
        box-shadow: 0 0 0.75rem hsl(from var(--color-accent-1) h s l / 30%);
        @include mixins.glass($blur: 5px);
    }

    h1 {
        margin: 0;
        font-size: clamp(var(--text-4xl), 8vw, var(--text-6xl));
        line-height: 1.1;
    }

    p {
        margin: 0.5rem 0 0;
        color: var(--color-text-1);
    }

    @media (width < 40rem) {
        .page-header {
            padding: 4rem 0 5rem;
        }

        .content {
            border-radius: 0;
            padding: 1.5rem 1rem;
        }
    }
</style>
