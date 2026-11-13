<script lang="ts">
    import Anchor from '#lib/svelte/components/routing/Anchor.svelte';
    import SubroutePreview from '#lib/svelte/components/routing/navbar/SubroutePreview.svelte';
    import {
        isExternalHref,
        siteHref,
        type SubrouteGroup,
    } from '#lib/svelte/components/routing/navbar/subroutes.ts';

    let {
        group,
        linkOrigin = '',
    }: {
        group: SubrouteGroup;
        /** Origin prefixed to the site's own links; see Navbar's `linkOrigin` */
        linkOrigin?: string;
    } = $props();

    // Href of the link whose preview is shown; null shows the group's own preview
    let previewedHref = $state<string | null>(null);
</script>

<div class="subrouter">
    <ul class="links">
        <li>
            <Anchor
                href={siteHref(group.href, linkOrigin)}
                external={false}
                class={{ previewing: previewedHref === null }}
                onmouseenter={() => (previewedHref = null)}
                onfocus={() => (previewedHref = null)}
            >
                {group.label}
            </Anchor>
        </li>
        {#each group.links as link (link.href)}
            <li>
                <!-- The site's own pages open in the same tab even when prefixed with another origin -->
                <Anchor
                    href={siteHref(link.href, linkOrigin)}
                    external={isExternalHref(link.href)}
                    class={{ previewing: previewedHref === link.href }}
                    onmouseenter={() => (previewedHref = link.href)}
                    onfocus={() => (previewedHref = link.href)}
                >
                    {link.label}
                    {#if isExternalHref(link.href)}
                        <span aria-hidden="true"> ↗</span>
                    {/if}
                </Anchor>
            </li>
        {/each}
    </ul>
    <div class="previews">
        <div class="preview" data-active={previewedHref === null}>
            <SubroutePreview preview={group.preview} />
        </div>
        {#each group.links as link (link.href)}
            <div class="preview" data-active={previewedHref === link.href}>
                <SubroutePreview preview={link.preview} />
            </div>
        {/each}
    </div>
</div>

<style lang="scss">
    @use '../../../../styles/mixins';

    // Container for the queries here and in SubroutePreview.svelte, so the layout responds to the
    // subrouter's own width rather than the viewport
    .subrouter {
        container: subrouter / inline-size;
        color: var(--nav-text-primary);
    }

    .previews {
        min-width: 0;
        // Narrow centered column under the router; the inline margins grow with the panel width
        max-width: 48rem;
        margin-inline: auto;
        padding: 2rem;
        // Stack every preview in the same single grid cell
        display: grid;
        grid-template: 1fr / 1fr;
    }

    .preview {
        grid-area: 1 / 1;
        min-width: 0;
        opacity: 0;
        visibility: hidden;
        // Duration comes from the global `*` rule in app.scss (which also handles reduced motion)
        transition-property: opacity, visibility;
        transition-timing-function: ease;

        &[data-active='true'] {
            opacity: 1;
            visibility: visible;
        }
    }

    // Horizontal row of links above the previews; wraps when it runs out of room
    .links {
        @include mixins.list-reset;
        padding: 0.5rem 2rem;
        display: flex;
        flex-wrap: wrap;
        justify-content: center;
        gap: 0 1.5rem;
        background-color: hsl(from var(--color-surface-1) h s l / 75%);
        box-shadow: var(--shadow-lg);
        // Paint the shadow above the previews that follow it
        position: relative;
        z-index: 1;

        // Links are rendered by Anchor, so they are reached with :global
        :global(.link) {
            display: inline-flex;
            align-items: center;
            // Comfortable touch target
            min-height: 2.75rem;
            border-bottom: 2px solid transparent;
            color: inherit;
            text-decoration: none;
            white-space: nowrap;
            transition-property: border-color;
            transition-timing-function: ease;

            &:focus-visible {
                outline: 0.125rem solid currentColor;
                outline-offset: 0.125rem;
                border-radius: var(--radius-sm);
            }
        }

        :global(.link.previewing) {
            border-bottom-color: currentColor;
        }
    }

    // Small screens: tighter spacing
    @container subrouter (width < 48rem) {
        .links {
            gap: 0 1.25rem;
            padding-inline: 1rem;
        }

        .previews {
            padding: 1rem;
        }
    }
</style>
