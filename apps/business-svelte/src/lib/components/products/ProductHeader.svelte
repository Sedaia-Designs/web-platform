<script lang="ts">
    import type { ProductImage } from '#lib/content/products/index.ts';

    let { title, tagline, image }: { title: string; tagline: string; image: ProductImage } = $props();
</script>

<header class="product-header">
    <div class="backdrop" style:background-image={`url(${image.src})`} aria-hidden="true"></div>
    <div class="content">
        <h1>{title}</h1>
        <p>{tagline}</p>
        <img src={image.src} alt={image.alt} width="800" />
    </div>
</header>

<style lang="scss">
    @use 'mixins';

    .product-header {
        position: relative;
        isolation: isolate;
        padding: 3rem 1rem 0;
        overflow: hidden;
        // Fade the background image into the page
        mask-image: linear-gradient(to top, transparent 0, black 4rem, black 100%);
    }

    // Blurred and dimmed so the background reads as atmosphere behind the sharp screenshot
    .backdrop {
        position: absolute;
        // Extend past the edges so the blur does not fade in from transparent at the sides
        inset: -2rem;
        z-index: -1;
        background-size: cover;
        background-position: center;
        filter: blur(12px) brightness(0.45) saturate(1.2);
    }

    .content {
        display: flex;
        flex-direction: column;
        align-items: center;
        max-width: var(--container-5xl);
        margin-inline: auto;
        padding: 1.5rem 1.5rem 0;
        text-align: center;
        border-radius: var(--radius-2xl) var(--radius-2xl) 0 0;
        background-color: hsl(from var(--color-surface-0) h s l / 70%);
        @include mixins.glass($blur: 5px);
    }

    h1 {
        margin: 0;
        color: var(--color-accent-0);
        font-size: clamp(var(--text-3xl), 6vw, var(--text-5xl));
        line-height: 1.15;
    }

    p {
        margin: 0.5rem 0 2rem;
        max-width: 60ch;
        color: var(--color-text-1);
    }

    img {
        display: block;
        width: min(100%, 50rem);
        height: auto;
        border: 1px solid var(--color-accent-0);
        border-bottom: 0;
        border-radius: var(--radius-xl) var(--radius-xl) 0 0;
        box-shadow: 0 0 1rem hsl(from var(--color-accent-0) h s l / 50%);
    }

    @media (width < 40rem) {
        .product-header {
            padding-inline: 0;
        }

        .content {
            border-radius: 0;
            padding-inline: 1rem;
        }
    }
</style>
