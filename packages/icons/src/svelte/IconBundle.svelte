<script lang="ts">
    import type { SVGAttributes } from 'svelte/elements';
    import { getIconMarkup, iconViewBox, type IconName } from '../registry.js';

    type Props = SVGAttributes<SVGSVGElement> & {
        name: IconName;
        /** Accessible name; omit for decorative icons, which are hidden from assistive technology. */
        label?: string;
    };

    let { name, label, class: className, ...rest }: Props = $props();

    const markup = $derived(getIconMarkup(name));
</script>

{#if markup}
    <span class="icon">
        <svg
            viewBox={iconViewBox}
            fill="currentColor"
            role={label ? 'img' : undefined}
            aria-label={label}
            aria-hidden={label ? undefined : 'true'}
            {...rest}
            class={className}
        >
            <!-- Trusted, local SVG files bundled at build time (`?raw` imports in registry.ts) -->
            <!-- eslint-disable-next-line svelte/no-at-html-tags -->
            {@html markup}
        </svg>
    </span>
{/if}

<style>
    .icon {
        display: inline-flex;
        width: 1.25em;
        height: 1.25em;
        flex-shrink: 0;
    }

    svg {
        width: 100%;
        height: 100%;
    }
</style>
