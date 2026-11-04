<script lang="ts">
    import NavItem from "#lib/components/routing/navbar/NavItem.svelte";

    // Routes that open the expanded router when hovered
    const expandableRoutes = new Set(["/products", "/creations", "/extras"]);

    let hoveredRoute = $state<string | null>(null);
    const expanded = $derived(hoveredRoute !== null && expandableRoutes.has(hoveredRoute));

    const setHoveredRoute = (href: string) => (hoveredRoute = href);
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
    <div class="expanded-router">
        <div class="subroute" data-active={hoveredRoute == "/products"}>Products</div>
        <div class="subroute" data-active={hoveredRoute == "/creations"}>Creations</div>
    </div>
</nav>

<style lang="scss">
    nav {
        padding: 0;
        margin: 0;
        top: 0;
        right: 0;
        left: 0;
        background-color: var(--nav-container-bg);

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
            height: 0;
            overflow-y: hidden;
            // Stack every subroute in the same single grid cell
            display: grid;
            grid-template: 1fr / 1fr;

            .subroute {
                grid-area: 1 / 1;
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

        &[data-expanded=true] {
            .expanded-router {
                height: 20rem;
            }
        }
    }
</style>