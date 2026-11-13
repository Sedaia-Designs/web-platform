<script lang="ts">
    import type { HTMLAnchorAttributes } from 'svelte/elements';
    import { page } from '$app/state';
    import Anchor from '#lib/svelte/components/routing/Anchor.svelte';
    import { isActiveRoute } from '#lib/svelte/components/routing/navbar/subroutes.ts';

    // Other attributes (event handlers, aria-*) and Anchor's `external` are passed through to the link
    let {
        href,
        children,
        ...rest
    }: HTMLAnchorAttributes & { href: string; external?: boolean } = $props();

    const active = $derived(isActiveRoute(page.url.pathname, href));
</script>

<span class="nav-item-slot">
    <Anchor
        {...rest}
        class={['nav-item', { active }]}
        aria-current={active ? 'page' : undefined}
        {href}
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
