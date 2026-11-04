<script lang="ts">
    import type { Snippet } from 'svelte';
    import { page } from '$app/state';

    let {
        href,
        children,
        onhover,
    }: { href: string; children?: Snippet; onhover?: (href: string) => void } = $props()

    const pathname = $derived(page.url.pathname);

</script>

<a class={`nav-item${pathname.endsWith(href) ? " active" : ""}`} href={href} onmouseenter={() => onhover?.(href)}>
    {@render children?.()}
</a>

<style lang="scss">
    .nav-item {
        padding-inline: 1rem;
        width: fit-content;
        height: 2.5rem;
        align-content: center;
        text-align: center;
        display: inline-block;
        color: var(--nav-text-primary);
        text-decoration: none;
        border-radius: 1.5rem;


        &.active {
            $color: hsl(314 100% 92%);
            box-shadow: 0 .1rem 0 inset  hsla(from $color h s l / 30%), 0 -.1rem 0 inset hsla(from $color h s l / 25%);
            background-image: linear-gradient(
                    to top,
                    hsla(from $color h s l / 15%),
                    hsla(from $color h s l / 5%),
                    hsla(from $color h s l / 15%),
            );
        }

        &:hover {
            $color: hsl(220 100% 90%);
            box-shadow: 0 .1rem 0 inset  hsla(from $color h s l / 30%), 0 -.1rem 0 inset hsla(from $color h s l / 25%);
            background-image: linear-gradient(
                    to top,
                    hsla(from $color h s l / 15%),
                    hsla(from $color h s l / 5%),
                    hsla(from $color h s l / 15%),
            );
        }
    }
</style>