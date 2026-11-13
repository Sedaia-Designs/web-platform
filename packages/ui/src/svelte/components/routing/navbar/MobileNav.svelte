<script lang="ts">
    // The navbar's phone layout: a hamburger menu listing every ribbon route. A route with subroutes
    // expands and collapses on tap to show its links underneath it; the subroute previews are left out.
    import Anchor from '#lib/svelte/components/routing/Anchor.svelte';
    import NavItem from '#lib/svelte/components/routing/navbar/NavItem.svelte';
    import { IconBundle } from '@sedaia/icons/svelte';
    import { page } from '$app/state';
    import { SvelteSet } from 'svelte/reactivity';
    import { untrack } from 'svelte';
    import {
        isActiveRoute,
        isExternalHref,
        siteHref,
        subrouteGroups,
    } from '#lib/svelte/components/routing/navbar/subroutes.ts';
    import { siteOrigins } from '#lib/sites.ts';

    let {
        routes,
        linkOrigin = '',
        open = $bindable(false),
    }: {
        /** Top-level routes, in the order of the desktop ribbon */
        routes: { href: string; label: string }[];
        /** Origin prefixed to the site's own links; see Navbar's `linkOrigin` */
        linkOrigin?: string;
        /** Whether the menu is open */
        open?: boolean;
    } = $props();

    const menuId = 'mobile-nav-menu';
    let toggleButton = $state<HTMLButtonElement>();

    const groupFor = (href: string) =>
        subrouteGroups.find((group) => group.href === href);

    const close = () => (open = false);

    // Groups whose subroute links are shown; the group holding the current page starts expanded
    const expandedGroups = new SvelteSet<string>();
    const groupId = (href: string) =>
        `mobile-subroute-${href.replace(/\W+/g, '')}`;

    function toggleGroup(href: string) {
        if (expandedGroups.has(href)) expandedGroups.delete(href);
        else expandedGroups.add(href);
    }

    $effect(() => {
        if (!open) return;
        const current = subrouteGroups.find((group) =>
            isActiveRoute(page.url.pathname, group.href),
        );
        // Untracked, so collapsing the group afterwards doesn't rerun this and reopen it
        if (current) untrack(() => expandedGroups.add(current.href));
    });

    // Close when a tap or focus lands outside the navbar. A tap on blank space inside the menu moves
    // focus to the page body, so focus-out alone can't tell it apart from leaving the navbar.
    function onOutside(event: Event) {
        if (!open) return;
        const nav = toggleButton?.closest('nav') ?? toggleButton;
        if (nav && !nav.contains(event.target as Node | null)) close();
    }

    function onKeydown(event: KeyboardEvent) {
        if (event.key !== 'Escape' || !open) return;
        event.preventDefault();
        close();
        toggleButton?.focus();
    }
</script>

<svelte:document onpointerdown={onOutside} onfocusin={onOutside} />

<!-- Escape is handled for the toggle and every link inside the menu at once -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="mobile-nav" onkeydown={onKeydown}>
    <button
        bind:this={toggleButton}
        type="button"
        class="toggle"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={open ? 'Close menu' : 'Open menu'}
        onclick={() => (open = !open)}
    >
        {#if open}
            <span class="close-glyph" aria-hidden="true">✕</span>
        {:else}
            <IconBundle name="hamburger" />
        {/if}
    </button>

    {#if open}
        <!-- Following a link closes the menu; the page behind it changes on its own -->
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
        <div
            id={menuId}
            class="menu"
            onclick={(event) => {
                if ((event.target as Element).closest('a')) close();
            }}
        >
            <ul class="routes">
                {#each routes as route (route.href)}
                    {@const group = groupFor(route.href)}
                    <li>
                        {#if group && group.links.length > 0}
                            {@const expanded = expandedGroups.has(group.href)}
                            <button
                                type="button"
                                class={[
                                    'group-toggle',
                                    {
                                        active: isActiveRoute(
                                            page.url.pathname,
                                            group.href,
                                        ),
                                    },
                                ]}
                                aria-expanded={expanded}
                                aria-controls={groupId(group.href)}
                                onclick={() => toggleGroup(group.href)}
                            >
                                {route.label}
                                <span class="chevron" aria-hidden="true">
                                    <IconBundle name="arrow-down" />
                                </span>
                            </button>
                            <div
                                id={groupId(group.href)}
                                class="subroutes"
                                data-expanded={expanded}
                                inert={!expanded}
                            >
                                <ul aria-label={route.label}>
                                    <li>
                                        <Anchor
                                            class="subroute-link"
                                            href={siteHref(
                                                group.href,
                                                linkOrigin,
                                            )}
                                            external={false}
                                        >
                                            {group.label}
                                        </Anchor>
                                    </li>
                                    {#each group.links as link (link.href)}
                                        <li>
                                            <!-- The site's own pages open in the same tab even when prefixed with another origin -->
                                            <Anchor
                                                class="subroute-link"
                                                href={siteHref(
                                                    link.href,
                                                    linkOrigin,
                                                )}
                                                external={isExternalHref(
                                                    link.href,
                                                )}
                                            >
                                                {link.label}
                                                {#if isExternalHref(link.href)}
                                                    <span aria-hidden="true">
                                                        ↗</span
                                                    >
                                                {/if}
                                            </Anchor>
                                        </li>
                                    {/each}
                                </ul>
                            </div>
                        {:else}
                            <NavItem
                                href={siteHref(route.href, linkOrigin)}
                                external={false}
                            >
                                {route.label}
                            </NavItem>
                        {/if}
                    </li>
                {/each}
                <li class="portfolio-item">
                    <Anchor
                        class="portfolio"
                        href={`${siteOrigins.portfolio}/`}
                        external={false}
                    >
                        Portfolio<IconBundle name="heart-book" />
                    </Anchor>
                </li>
            </ul>
        </div>
    {/if}
</div>

<style lang="scss">
    @use '../../../../styles/mixins';

    .mobile-nav {
        display: contents;
    }

    // Sized to match the round logo and social buttons beside it
    .toggle {
        display: inline-grid;
        place-items: center;
        width: 2.25rem;
        height: 2.25rem;
        padding: 0;
        border: none;
        border-radius: 50%;
        font: inherit;
        color: var(--nav-text-primary);
        background-color: hsl(from var(--color-surface-0) h s l / 50%);
        cursor: pointer;
        transition-property: filter;
        @include mixins.glass;

        &:hover,
        &[aria-expanded='true'] {
            filter: drop-shadow(
                0 0 0.4rem hsl(from var(--color-accent-1) h s l / 60%)
            );
        }
    }

    .close-glyph {
        font-size: 1rem;
        line-height: 1;
    }

    // Drops down below the ribbon, across the full width of the navbar. On phones the navbar is only
    // the ribbon (the desktop subroute panels are hidden), so 100% is the bottom of the ribbon
    .menu {
        position: absolute;
        top: 100%;
        right: 0;
        left: 0;
        max-height: calc(100dvh - var(--nav-ribbon-height, 3rem));
        overflow-y: auto;
        overscroll-behavior: contain;
        background-color: var(--color-surface-nav);
        box-shadow: var(--shadow-lg);
        color: var(--nav-text-primary);
        // Duration comes from the global `*` rule in app.scss (which also handles reduced motion)
        transition-property: opacity, translate;
        transition-timing-function: ease;

        @starting-style {
            opacity: 0;
            translate: 0 -0.5rem;
        }
    }

    .routes {
        @include mixins.list-reset;
        display: flex;
        flex-direction: column;
        gap: 0.25rem;
        padding: 0.75rem 1rem 1rem;

        // NavItem sizes its pill to the label; stretch it across the menu as a full-width touch target
        :global(.nav-item) {
            display: flex;
            align-items: center;
            width: 100%;
            height: 2.75rem;
            text-align: start;
        }
    }

    // Parent of a subroute group: looks like the NavItem pills beside it, and expands its links
    .group-toggle {
        display: flex;
        align-items: center;
        justify-content: space-between;
        width: 100%;
        height: 2.75rem;
        padding-inline: 1rem;
        border: none;
        border-radius: 1.5rem;
        font: inherit;
        color: var(--nav-text-primary);
        background: none;
        cursor: pointer;

        &.active {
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

        .chevron {
            display: inline-grid;
            place-items: center;
            transition-property: rotate;
            transition-timing-function: ease;
        }

        &[aria-expanded='true'] .chevron {
            rotate: 180deg;
        }
    }

    // A route's subroute links, indented under it with a guide line. Collapsed groups shrink to no
    // height; visibility flips after the collapse finishes, so hidden links can't be reached
    .subroutes {
        display: grid;
        grid-template-rows: 0fr;
        visibility: hidden;
        transition-property: grid-template-rows, visibility;
        transition-timing-function: ease;

        &[data-expanded='true'] {
            grid-template-rows: 1fr;
            visibility: visible;
        }
    }

    .subroutes ul {
        @include mixins.list-reset;
        min-height: 0;
        overflow: hidden;
        margin-inline-start: 1.5rem;
        padding-inline-start: 0.75rem;
        border-inline-start: 1px solid
            hsl(from var(--nav-text-primary) h s l / 25%);

        // Rendered by Anchor, so reached with :global
        :global(.subroute-link) {
            display: flex;
            align-items: center;
            min-height: 2.75rem;
            padding-inline: 0.5rem;
            color: var(--color-text-1);
            text-decoration: none;
            transition-property: color;

            &:hover {
                color: var(--nav-text-primary);
            }
        }
    }

    .portfolio-item {
        margin-top: 0.5rem;
        padding-top: 0.75rem;
        border-top: 1px solid hsl(from var(--nav-text-primary) h s l / 15%);

        :global(.portfolio) {
            @include mixins.glass-button;

            min-height: 2.75rem;
            width: 100%;
            justify-content: center;
        }
    }
</style>
