<script lang="ts">
    import NavItem from '#lib/components/routing/navbar/NavItem.svelte';
    import Subrouter from '#lib/components/routing/navbar/Subrouter.svelte';
    import { subrouteGroups } from '#lib/components/routing/navbar/subroutes.ts';
    import logo from '#lib/assets/sedaia-logo.svg';
    import Anchor from '#lib/components/routing/Anchor.svelte';
    import { IconBundle, type IconName } from '@sedaia/icons/svelte';
    import { socialLinks, type ExternalLink } from '#lib/content/links.ts';

    // Social links with an icon get a button in the ribbon; give a link an icon in links.ts to add it here
    const navbarSocialLinks = socialLinks.filter(
        (link): link is ExternalLink & { icon: IconName } =>
            link.icon !== undefined,
    );

    // Routes that open the expanded router when hovered
    const expandableRoutes = new Set(subrouteGroups.map((group) => group.href));

    let hoveredRoute = $state<string | null>(null);
    const expanded = $derived(
        hoveredRoute !== null && expandableRoutes.has(hoveredRoute),
    );

    const setHoveredRoute = (href: string) => (hoveredRoute = href);

    // Rendered height (px) of each subroute's content, kept up to date by `bind:offsetHeight`
    const subrouteHeights = $state<Record<string, number>>({});
    const expandedHeight = $derived(
        expanded && hoveredRoute ? (subrouteHeights[hoveredRoute] ?? 0) : 0,
    );
</script>

<nav data-expanded={expanded} onmouseleave={() => (hoveredRoute = null)}>
    <div class="nav-ribbon">
        <div class="branding">
            <Anchor class="logo" href="/" aria-label="Sedaia Designs home">
                <img src={logo} alt="" width="16" height="16" />
            </Anchor>
        </div>
        <div class="router">
            <NavItem href="/" onhover={setHoveredRoute}>Home</NavItem>
            <NavItem href="/products" onhover={setHoveredRoute}
                >Products</NavItem
            >
            <NavItem href="/creations" onhover={setHoveredRoute}
                >Creations</NavItem
            >
            <NavItem href="/extras" onhover={setHoveredRoute}>Extras</NavItem>
            <NavItem href="/contact" onhover={setHoveredRoute}>Contact</NavItem>
        </div>
        <div class="extra">
            {#each navbarSocialLinks as social (social.href)}
                <Anchor
                    class="social"
                    href={social.href}
                    aria-label={social.label}
                    title={social.label}
                >
                    <IconBundle name={social.icon} />
                </Anchor>
            {/each}
        </div>
    </div>
    <div class="expanded-router" style:height={`${expandedHeight}px`}>
        {#each subrouteGroups as group (group.href)}
            <div
                class="subroute"
                data-active={hoveredRoute == group.href}
                bind:offsetHeight={subrouteHeights[group.href]}
            >
                <Subrouter {group} />
            </div>
        {/each}
    </div>
</nav>

<style lang="scss">
    @use 'mixins';

    nav {
        // Overlay the page content; +layout.svelte offsets <main> by the ribbon height
        position: absolute;
        z-index: 100;
        padding: 0;
        margin: 0;
        top: 0;
        right: 0;
        left: 0;
        background-color: var(--color-surface-nav);

        .nav-ribbon {
            height: var(--nav-ribbon-height);
            display: grid;
            grid-template-columns: 1fr 3fr 1fr;
            align-content: center;

            .branding {
                display: flex;
                align-items: center;
                padding-inline-start: 0.75rem;
            }

            // Rendered by Anchor, so reached with :global
            :global(.logo) {
                display: inline-grid;
                place-items: center;
                width: 2.25rem;
                height: 2.25rem;
                border-radius: 50%;
                background-color: hsl(from var(--color-surface-0) h s l / 50%);
                transition-property: filter;
                @include mixins.glass;

                // A filter glow keeps the glass mixin's inset box-shadow intact
                &:hover {
                    filter: drop-shadow(
                        0 0 0.4rem hsl(from var(--color-accent-1) h s l / 60%)
                    );
                }
            }

            // Scoped selectors can't follow :global(.logo), so the logo image is styled from .branding
            .branding img {
                width: 1.5rem;
                height: 1.5rem;
                // Keep the pixel-art logo crisp when scaled up
                image-rendering: pixelated;
            }

            .router {
                display: flex;
                justify-content: center;
            }

            .extra {
                display: flex;
                align-items: center;
                justify-content: flex-end;
                gap: 0.5rem;
                padding-inline-end: 0.75rem;

                // Rendered by Anchor, so reached with :global; sized to match the logo button
                :global(.social) {
                    display: inline-grid;
                    place-items: center;
                    width: 2.25rem;
                    height: 2.25rem;
                    border-radius: 50%;
                    color: var(--nav-text-primary);
                    background-color: hsl(
                        from var(--color-surface-0) h s l / 50%
                    );
                    transition-property: filter;
                    @include mixins.glass;

                    &:hover {
                        filter: drop-shadow(
                            0 0 0.4rem
                                hsl(from var(--color-accent-1) h s l / 60%)
                        );
                    }
                }
            }
        }

        .expanded-router {
            // Height is set inline from the hovered subroute's measured content height
            overflow-y: hidden;
            transition-property: height;
            transition-timing-function: ease;
            // Stack every subroute in the same single grid cell
            display: grid;
            grid-template: 1fr / 1fr;

            .subroute {
                grid-area: 1 / 1;
                // Size to its own content instead of stretching to the tallest subroute, so each can be measured
                align-self: start;
                opacity: 0;
                visibility: hidden;
                // Duration comes from the global `*` rule in app.scss (which also handles reduced motion).
                // visibility flips after the fade-out finishes, so hidden subroutes can't be clicked
                transition-property: opacity, visibility;
                transition-timing-function: ease;

                &[data-active='true'] {
                    opacity: 1;
                    visibility: visible;
                }
            }
        }
    }
</style>
