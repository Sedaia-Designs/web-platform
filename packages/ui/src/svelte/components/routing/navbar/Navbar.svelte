<script lang="ts">
    import NavItem from '#lib/svelte/components/routing/navbar/NavItem.svelte';
    import Subrouter from '#lib/svelte/components/routing/navbar/Subrouter.svelte';
    import MobileNav from '#lib/svelte/components/routing/navbar/MobileNav.svelte';
    import {
        siteHref,
        subrouteGroups,
    } from '#lib/svelte/components/routing/navbar/subroutes.ts';
    import logo from '#lib/assets/sedaia-logo.svg';
    import Anchor from '#lib/svelte/components/routing/Anchor.svelte';
    import { IconBundle, type IconName } from '@sedaia/icons/svelte';
    import { socialLinks, type ExternalLink } from '#lib/content/links.ts';
    import { tick } from 'svelte';
    import { siteOrigins } from '#lib/sites.ts';

    let {
        linkOrigin = '',
    }: {
        /**
         * Origin prefixed to the links to the business site's pages, for the navbar on the portfolio
         * site (`siteOrigins.business`). They still open in the same tab.
         */
        linkOrigin?: string;
    } = $props();

    // Social links with an icon get a button in the ribbon; give a link an icon in links.ts to add it here
    const navbarSocialLinks = socialLinks.filter(
        (link): link is ExternalLink & { icon: IconName } =>
            link.icon !== undefined,
    );

    const ribbonRoutes = [
        { href: '/', label: 'Home' },
        { href: '/products', label: 'Products' },
        { href: '/creations', label: 'Creations' },
        { href: '/extras', label: 'Extras' },
        { href: '/contact', label: 'Contact' },
    ];

    // Routes that open the expanded router when hovered or focused
    const expandableRoutes = new Set(subrouteGroups.map((group) => group.href));
    const panelId = (href: string) => `subroute-${href.replace(/\W+/g, '')}`;

    // Ribbon route whose subroute is shown; null (or a route without one) collapses the router
    let openRoute = $state<string | null>(null);
    const expanded = $derived(
        openRoute !== null && expandableRoutes.has(openRoute),
    );

    // The ribbon link that opened the panel, so Escape can return focus to it
    let trigger: HTMLElement | undefined;
    const panels: Record<string, HTMLElement> = {};

    const close = () => (openRoute = null);

    function open(href: string, event: Event) {
        trigger = event.currentTarget as HTMLElement;
        openRoute = href;
    }

    const panelLinks = () =>
        Array.from(
            (openRoute && panels[openRoute]?.querySelectorAll('a')) || [],
        );

    // ArrowDown on a ribbon link with a subroute moves focus to the subroute's first link
    async function onRibbonKeydown(event: KeyboardEvent, href: string) {
        if (event.key !== 'ArrowDown' || !expandableRoutes.has(href)) return;
        event.preventDefault();
        open(href, event);
        // Let the panel become visible (and so focusable) before focusing inside it
        await tick();
        panelLinks()[0]?.focus();
    }

    // Arrow, Home, and End keys move between the links of the open subroute
    function onPanelKeydown(event: KeyboardEvent) {
        const links = panelLinks();
        const current = links.indexOf(event.target as HTMLAnchorElement);
        if (current === -1) return;
        const next = {
            ArrowDown: (current + 1) % links.length,
            ArrowRight: (current + 1) % links.length,
            ArrowUp: (current - 1 + links.length) % links.length,
            ArrowLeft: (current - 1 + links.length) % links.length,
            Home: 0,
            End: links.length - 1,
        }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        links[next].focus();
    }

    function onNavKeydown(event: KeyboardEvent) {
        if (event.key !== 'Escape' || !expanded) return;
        event.preventDefault();
        // Refocusing the trigger reopens its subroute, so close afterwards
        trigger?.focus();
        close();
    }

    function onNavFocusout(event: FocusEvent) {
        const nav = event.currentTarget as HTMLElement;
        if (!nav.contains(event.relatedTarget as Node | null)) close();
    }

    // Rendered height (px) of each subroute's content, kept up to date by `bind:offsetHeight`
    const subrouteHeights = $state<Record<string, number>>({});
    const expandedHeight = $derived(
        expanded && openRoute ? (subrouteHeights[openRoute] ?? 0) : 0,
    );
</script>

<!-- Escape and focus-out are handled for every focusable link inside the navigation at once -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<nav
    data-expanded={expanded}
    onmouseleave={close}
    onkeydown={onNavKeydown}
    onfocusout={onNavFocusout}
>
    <div class="nav-ribbon">
        <div class="branding">
            <Anchor
                class="logo"
                href={siteHref('/', linkOrigin)}
                external={false}
                aria-label="Sedaia Designs home"
                onfocus={close}
            >
                <img src={logo} alt="" width="16" height="16" />
            </Anchor>
        </div>
        <div class="router">
            {#each ribbonRoutes as route (route.href)}
                {@const expandable = expandableRoutes.has(route.href)}
                <NavItem
                    href={siteHref(route.href, linkOrigin)}
                    external={false}
                    onmouseenter={(event) => open(route.href, event)}
                    onfocus={(event) => open(route.href, event)}
                    onkeydown={(event) => onRibbonKeydown(event, route.href)}
                    aria-expanded={expandable
                        ? expanded && openRoute === route.href
                        : undefined}
                    aria-controls={expandable ? panelId(route.href) : undefined}
                    aria-describedby={expandable ? 'subroute-hint' : undefined}
                >
                    {route.label}
                </NavItem>
            {/each}
            <span id="subroute-hint" class="visually-hidden">
                Press the down arrow key to open this menu.
            </span>
        </div>
        <div class="extra">
            <Anchor
                class="portfolio"
                href={`${siteOrigins.portfolio}/`}
                external={false}
                onmouseenter={close}
                onfocus={close}
            >
                Portfolio<IconBundle name="heart-book" />
            </Anchor>
            {#each navbarSocialLinks as social (social.href)}
                <Anchor
                    class="social"
                    href={social.href}
                    aria-label={social.label}
                    title={social.label}
                    onfocus={close}
                >
                    <IconBundle name={social.icon} />
                </Anchor>
            {/each}
            <div class="mobile-only">
                <MobileNav routes={ribbonRoutes} {linkOrigin} />
            </div>
        </div>
    </div>
    <!-- Keyboard handling for the links inside the subroutes; each link is focusable itself -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
        class="expanded-router"
        style:height={`${expandedHeight}px`}
        onkeydown={onPanelKeydown}
    >
        {#each subrouteGroups as group (group.href)}
            {@const active = expanded && openRoute === group.href}
            <div
                id={panelId(group.href)}
                class="subroute"
                data-active={active}
                inert={!active}
                bind:this={panels[group.href]}
                bind:offsetHeight={subrouteHeights[group.href]}
            >
                <Subrouter {group} {linkOrigin} />
            </div>
        {/each}
    </div>
</nav>

<style lang="scss">
    @use '../../../../styles/mixins';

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

                // Text pill to the portfolio site, the same height as the round buttons beside it
                // Only the ribbon's own pill, not the one in the mobile menu
                > :global(.portfolio) {
                    @include mixins.glass-button;

                    min-height: 2.25rem;
                    padding-inline: 0.875rem;
                    font-size: var(--text-sm);
                }
            }
        }

        // Phones: the routes and the portfolio label move into the hamburger menu (MobileNav.svelte),
        // which lists the subroute links without their previews
        @media (width < 48rem) {
            .nav-ribbon {
                grid-template-columns: auto 1fr;
            }

            .nav-ribbon .router,
            .nav-ribbon .extra > :global(.portfolio),
            .expanded-router {
                display: none;
            }
        }

        .mobile-only {
            display: contents;
        }

        @media (width >= 48rem) {
            .mobile-only {
                display: none;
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
