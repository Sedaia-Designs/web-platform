<script lang="ts">
    import type { Snippet } from 'svelte';
    import { page } from '$app/state';
    import Anchor from '#lib/components/routing/Anchor.svelte';

    let {
        href,
        children,
        onhover,
    }: { href: string; children?: Snippet; onhover?: (href: string) => void } =
        $props();

    const pathname = $derived(page.url.pathname);
</script>

<span class="nav-item-slot">
    <Anchor
        class={['nav-item', { active: pathname.endsWith(href) }]}
        {href}
        onmouseenter={() => onhover?.(href)}
    >
        {@render children?.()}
    </Anchor>
</span>

<style lang="scss">
    // The link is rendered by Anchor, so its styles are reached through this wrapper
    .nav-item-slot {
        display: contents;
    }

    .nav-item-slot :global(.nav-item) {
        padding-inline: 1rem;
        width: fit-content;
        height: 2.5rem;
        align-content: center;
        text-align: center;
        display: inline-block;
        color: var(--nav-text-primary);
        text-decoration: none;
        border-radius: 1.5rem;
    }

    .nav-item-slot :global(.nav-item.active) {
        $color: hsl(314 100% 92%);
        box-shadow:
            0 0.1rem 0 inset hsla(from $color h s l / 30%),
            0 -0.1rem 0 inset hsla(from $color h s l / 25%);
        background-image: linear-gradient(
            to top,
            hsla(from $color h s l / 15%),
            hsla(from $color h s l / 5%),
            hsla(from $color h s l / 15%)
        );
    }

    // After .active so hovering the current route still shows the hover tint
    .nav-item-slot :global(.nav-item) {
        &:hover {
            $color: hsl(220 100% 90%);
            box-shadow:
                0 0.1rem 0 inset hsla(from $color h s l / 30%),
                0 -0.1rem 0 inset hsla(from $color h s l / 25%);
            background-image: linear-gradient(
                to top,
                hsla(from $color h s l / 15%),
                hsla(from $color h s l / 5%),
                hsla(from $color h s l / 15%)
            );
        }
    }
</style>
