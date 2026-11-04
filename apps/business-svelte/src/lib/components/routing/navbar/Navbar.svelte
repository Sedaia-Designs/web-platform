<script lang="ts">
    import NavItem from "#lib/components/routing/navbar/NavItem.svelte";
    import Subrouter from "#lib/components/routing/navbar/Subrouter.svelte";
    import { subrouteGroups } from "#lib/components/routing/navbar/subroutes.ts";

    // Routes that open the expanded router when hovered
    const expandableRoutes = new Set(subrouteGroups.map((group) => group.href));

    let hoveredRoute = $state<string | null>(null);
    const expanded = $derived(hoveredRoute !== null && expandableRoutes.has(hoveredRoute));

    const setHoveredRoute = (href: string) => (hoveredRoute = href);

    // Rendered height (px) of each subroute's content, kept up to date by `bind:offsetHeight`
    const subrouteHeights = $state<Record<string, number>>({});
    const expandedHeight = $derived(expanded && hoveredRoute ? (subrouteHeights[hoveredRoute] ?? 0) : 0);
</script>

<nav data-expanded={expanded} onmouseleave={() => (hoveredRoute = null)}>
    <div class="nav-ribbon">
        <div class="branding">

        </div>
        <div class="router">
            <NavItem href="/" onhover={setHoveredRoute}>Home</NavItem>
            <NavItem href="/products" onhover={setHoveredRoute}>Products</NavItem>
            <NavItem href="/creations" onhover={setHoveredRoute}>Creations</NavItem>
            <NavItem href="/extras" onhover={setHoveredRoute}>Extras</NavItem>
            <NavItem href="/contact" onhover={setHoveredRoute}>Contact</NavItem>
        </div>
        <div class="extra">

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
    nav {
        padding: 0;
        margin: 0;
        top: 0;
        right: 0;
        left: 0;
        background-color: var(--color-surface-nav);

        .nav-ribbon {
            height: 3rem;
            display: grid;
            grid-template-columns: 1fr 3fr 1fr;
            align-content: center;


            .router {
                display: flex;
                justify-content: center;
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

                &[data-active=true] {
                    opacity: 1;
                    visibility: visible;
                }
            }
        }
    }
</style>