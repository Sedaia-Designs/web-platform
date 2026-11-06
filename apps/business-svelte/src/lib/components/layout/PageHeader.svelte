<script lang="ts">
    // Standard page header: a title card over a full-width background render.
    import { cdnUrl } from '@sedaia/ui-svelte';

    let {
        eyebrow = "Sedaia Designs",
        title,
        description,
        image,
        credit
    }: {
        eyebrow: string;
        title: string;
        description?: string;
        /** Root-relative CDN path of the background image, or direct url */
        image: string;
        /** Credit to the image */
        credit: string
    } = $props();
</script>

<header class="page-header">
    <!-- An <img> rather than a CSS background, so the preload scanner finds it early -->
    <img class="backdrop" src={cdnUrl(image)} alt="" fetchpriority="high" />
    <div class="content">
        <div class="intro">
            <span class="eyebrow">{eyebrow}</span>
            <h1>{title}</h1>
            {#if description}
                <p class="description">{description}</p>
            {/if}
        </div>
        <p class="credit">Featured render: <span>{credit}</span></p>
    </div>
</header>

<style lang="scss">
    @use 'mixins';

    .page-header {
        position: relative;
        display: flex;
        align-items: flex-end;
        min-height: min(40svh, 20rem);
        overflow: hidden;

        // Fade the render into the page background so the next section continues from it
        &::after {
            content: '';
            position: absolute;
            inset: 0;
            background: linear-gradient(
                    to top,
                    var(--color-surface-0) 0%,
                    hsl(from var(--color-surface-0) h s l / 85%) 10%,
                    hsl(from var(--color-surface-0) h s l / 20%) 25%,
                    transparent 100%
            );
        }
    }

    .backdrop {
        position: absolute;
        z-index: -1;
        inset: 0;
        width: 100%;
        height: 100%;
        object-fit: cover;
        filter: brightness(35%);
    }

    .content {
        @include mixins.section-column;

        position: relative;
        z-index: 1;
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        justify-content: space-between;
        gap: 2rem;
        padding-block: 3rem 4.5rem;
    }

    .intro {
        max-width: 45rem;
    }

    .eyebrow {
        color: var(--color-accent-0);

        &::after {
            display: block;
            content: '';
            width: 4rem;
            height: .15rem;
            margin-block: .5rem;
            background-color: var(--color-accent-0);
            inset: 0;
        }
    }

    h1 {
        margin: 0;
        font-size: clamp(var(--text-2xl), 4vw, var(--text-5xl));
        font-weight: var(--font-weight-extrabold);
        line-height: 1;
        letter-spacing: var(--tracking-tight);
    }

    .description {
        margin: 1.25rem 0 0;
        max-width: 35rem;
        color: var(--color-text-1);
        font-size: var(--text-lg);
    }

    .credit {
        margin: 0;
        color: var(--color-zinc-400);
        font-size: var(--text-sm);

        span {
            color: var(--color-text-1);
        }
    }

</style>
