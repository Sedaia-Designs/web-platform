<script lang="ts">
    // Sakura Sedaia's personal portfolio, ported from apps/portfolio. It sits outside the (site)
    // group, so it renders without the business navbar and footer. The personal domain serves it as
    // its home page through `src/hooks.ts` and the root vercel.json.
    import { onMount } from 'svelte';
    import { IconBundle } from '@sedaia/icons/svelte';
    import RenderModal from '#lib/components/creations/RenderModal.svelte';
    import { getLatestRenders, type RenderCatalog } from '#lib/api/renders.ts';
    import Anchor from '#lib/components/routing/Anchor.svelte';
    import ProjectCard from '#lib/components/portfolio/ProjectCard.svelte';
    import RenderCard from '#lib/components/portfolio/RenderCard.svelte';
    import RenderToggle from '#lib/components/portfolio/RenderToggle.svelte';
    import { portfolioCanonicalUrl } from '#lib/portfolio-host.ts';

    // Business links use the SolidJS site's URLs, which work in production today; once the SvelteKit
    // app serves sedaia-designs.org, `src/hooks.server.ts` redirects them to the moved pages.
    const sacrProduct =
        'https://www.sedaia-designs.org/products/sakura-character-rig';

    const contacts = [
        {
            label: 'Email',
            icon: 'envelope',
            href: 'mailto:email@sakura-sedaia.com',
        },
        {
            label: 'Discord',
            icon: 'discord',
            href: 'https://discord.com/users/705154478382252053',
        },
        {
            label: 'Telegram',
            icon: 'telegram',
            href: 'https://t.me/SakuraSedaia',
        },
    ] as const;

    const techStacks = [
        {
            title: 'Web Dev',
            items: [
                {
                    label: 'HTML/CSS',
                    href: 'https://developer.mozilla.org/en-US/docs/Web/',
                    use: 'Document structure and styling.',
                },
                {
                    label: 'SCSS',
                    href: 'https://sass-lang.com/',
                    use: 'Advanced styling.',
                },
                {
                    label: 'SolidJS',
                    href: 'https://www.solidjs.com/',
                    use: 'Reactive web framework.',
                },
                {
                    label: 'TypeScript',
                    href: 'https://www.typescriptlang.org/docs/',
                    use: 'Interactive logic.',
                },
            ],
        },
        {
            title: 'Other',
            items: [
                {
                    label: 'Kotlin',
                    href: 'https://kotlinlang.org/',
                    use: 'General-purpose JVM and multiplatform application development.',
                },
                {
                    label: 'Ktor',
                    href: 'https://ktor.io/',
                    use: 'Backend APIs and server application development.',
                },
                {
                    label: 'Blender Python API',
                    href: 'https://docs.blender.org/api/current/index.html',
                    use: '3D automation and tool scripting in Python.',
                },
                {
                    label: 'Python 3',
                    href: 'https://www.python.org/',
                    use: 'General purpose software development.',
                },
            ],
        },
    ];

    // Hiding the content reveals the render collage behind it
    let showRenders = $state(false);

    // The same API call as the business homepage's render showcase. The page is prerendered, so
    // the renders are fetched in the browser only.
    const RENDER_COUNT = 5;
    let renders = $state<Promise<RenderCatalog>>();
    let modal = $state<RenderModal>();

    onMount(() => {
        renders = getLatestRenders(RENDER_COUNT);
    });
</script>

{#snippet placeholders()}
    <div role="status" aria-label="Loading renders">
        {#each { length: RENDER_COUNT } as _, i (i)}
            <span class="skeleton render-placeholder" aria-hidden="true"></span>
        {/each}
    </div>
{/snippet}

<svelte:head>
    <title>Sakura Sedaia</title>
    <meta
        name="description"
        content="Portfolio of Sakura Sedaia: novice web engineer and Minecraft 3D artist."
    />
    <link rel="canonical" href={portfolioCanonicalUrl} />
</svelte:head>

<div class="portfolio" class:show-renders={showRenders}>
    <RenderToggle bind:checked={showRenders} />

    <div class="container" inert={showRenders}>
        <aside class="site-moved">
            <h2>There's been a shakeup!</h2>
            <p>
                This new portfolio is taking over the domain. The previous
                Sedaia Designs website has moved to <Anchor
                    href="https://sedaia-designs.org"
                    target="_self">sedaia-designs.org</Anchor
                >.
            </p>
        </aside>

        <nav class="top-nav" aria-label="Portfolio">
            <Anchor class="home" href={portfolioCanonicalUrl} target="_self"
                >Portfolio</Anchor
            >
            <ul>
                <li>
                    <Anchor href="https://www.sedaia-designs.org"
                        >Sedaia Designs</Anchor
                    >
                </li>
                <li>
                    <Anchor href="https://gitlab.com/SakuraSedaia"
                        >Gitlab</Anchor
                    >
                </li>
            </ul>
        </nav>

        <main>
            <header>
                <img
                    src="/images/camera/iowa_motor_speedway_garage_selfie.avif"
                    alt="Selfie of me at the IndyCar Race at Iowa Motor Speedway in June 2025"
                    width="300"
                    class="about-image"
                />
                <h1>Sakura Sedaia</h1>
                <p class="subtitle">
                    Novice Web Engineer and Minecraft 3D Artist
                </p>
            </header>

            <section aria-labelledby="background-title">
                <h2 id="background-title">My Background</h2>
                <p>
                    I am an experienced multi-disciplinary technician, 3D Voxel
                    artist, and novice software engineer with a diverse
                    background. I got my start in 2017 when I got introduced to
                    the world of HTML development by a senior friend in high
                    school, and since then my skills have only grown, and
                    passion for computers, cars, and communications has only
                    grown!
                </p>
                <p>
                    My love for computers starts from a young age, when I got my
                    first personal computer in 2014. It would be then that I
                    began experimenting with Computer Generated Graphics using <Anchor
                        href="https://blender.org">Blender 3D</Anchor
                    >, a free and open source 3D Rendering, Video Composition,
                    and Image Processing suite
                </p>

                <h3>My skills</h3>
                <ul>
                    <li>
                        <strong>3D Rendering &amp; Rigging:</strong> Crafting Minecraft
                        based models and rigs using Blender since 2015.
                    </li>
                    <li>
                        <strong>Software Development:</strong> Building reactive web
                        applications with SolidJS and developing custom tooling using
                        Python and Kotlin.
                    </li>
                    <li>
                        <strong>Hands-on Technical:</strong> Extensive background
                        as an automotive and tire technician, currently traveling
                        the country as an asset recovery technician.
                    </li>
                </ul>
            </section>

            <section aria-labelledby="tech-title">
                <h2 id="tech-title">Technical Expertise</h2>
                <div class="tech-grid">
                    {#each techStacks as stack (stack.title)}
                        <div class="tech-list">
                            <h3>{stack.title}</h3>
                            <ul>
                                {#each stack.items as item (item.href)}
                                    <li>
                                        <Anchor href={item.href}
                                            >{item.label}</Anchor
                                        >
                                        - {item.use}
                                    </li>
                                {/each}
                            </ul>
                        </div>
                    {/each}
                </div>
            </section>

            <section aria-labelledby="software-title">
                <h2 id="software-title">Software Projects</h2>
                <p>
                    A collection of technical achievements in software
                    engineering, custom tooling, and workflow automation
                    designed to solve real-world pipeline challenges and provide
                    practical utility to designers and developers.
                </p>

                <ProjectCard
                    title="Blender Development for Pycharm"
                    links={[
                        {
                            label: 'Project Page',
                            href: 'https://www.sedaia-designs.org/products/blender-development',
                        },
                        {
                            label: 'Source',
                            href: 'https://github.com/Sedaia-Designs/blender_pycharm',
                        },
                        {
                            label: 'Documentation',
                            href: 'https://docs.sedaia-designs.org/blender-dev/',
                        },
                    ]}
                >
                    <p>
                        <strong>Blender Development</strong> is a plugin
                        originally developed for PyCharm. The original idea is
                        based on the
                        <Anchor
                            href="https://github.com/JacquesLucke/blender_vscode"
                            >Blender Development</Anchor
                        > extension by Jacques Lucke for Visual Studio Code, of which
                        my plugin's core Python runtime is forked from. The plugin
                        is developed in Kotlin, and is heavily integrated into the
                        Intellij Platform SDK, granting it more advanced and integrated
                        features including:
                    </p>
                    <ul>
                        <li>Managed Blender Installs</li>
                        <li>Access to Pycharm's advanced debugging tools</li>
                        <li>Python Intellisense Stub installations</li>
                    </ul>
                    <p>
                        The plugin is currently at version 1.0.0 Beta 3, with
                        the main development being focused on refinement and
                        security in preparation for a full 1.0.0 release.
                    </p>
                </ProjectCard>

                <ProjectCard
                    title="Advanced Character Rig"
                    links={[
                        { label: 'Project Page', href: sacrProduct },
                        {
                            label: 'Source',
                            href: 'https://github.com/Sedaia-Designs/Advanced-Character-Rig',
                        },
                        {
                            label: 'Documentation',
                            href: 'https://docs.sedaia-designs.org/sacr/',
                        },
                    ]}
                >
                    <p>
                        <strong>Sakura Advanced Character Rig (SACR)</strong> is a
                        Blender rig and toolkit for creating Minecraft-style character
                        renders. The project brings its independently released components
                        together in one repository, including:
                    </p>
                    <ul>
                        <li>
                            Character rig releases, source assets, and
                            supporting files
                        </li>
                        <li>
                            Sakura Rig Utilities for rig and skin management
                            workflows
                        </li>
                        <li>
                            Reusable Blender scripts for specialized, one-off
                            tasks
                        </li>
                    </ul>
                    <p>
                        The rig is actively maintained across Blender versions,
                        while Sakura Rig Utilities is in early development as
                        the future home for discovering, downloading, and
                        importing SACR rigs directly in Blender.
                    </p>
                </ProjectCard>
            </section>

            <section aria-labelledby="renders-title">
                <h2 id="renders-title">3D Render Achievements</h2>
                <p>
                    A showcase of creative and technical achievements in 3D
                    voxel art, character staging, and visual storytelling
                    created with Blender, focusing on advanced lighting,
                    rigging, and atmospheric scene composition.
                </p>

                <p>
                    <Anchor
                        href="https://www.sedaia-designs.org/creations/renders"
                        >View the full gallery</Anchor
                    >
                </p>

                {#if renders}
                    {#await renders}
                        {@render placeholders()}
                    {:then list}
                        {#each list as render (render.slug)}
                            <RenderCard
                                {render}
                                onopen={() => modal?.open(render)}
                            />
                        {:else}
                            <p>No renders have been published yet.</p>
                        {/each}
                    {:catch}
                        <p role="alert">Renders could not be loaded.</p>
                    {/await}
                {:else}
                    {@render placeholders()}
                {/if}
            </section>

            <section aria-labelledby="contact-title">
                <h2 id="contact-title">Contact</h2>
                <p>
                    Like what you see and want to work with me? Feel free to
                    shoot me an email, or a message on Discord or Telegram!
                </p>
                <ul class="contact-links">
                    {#each contacts as contact (contact.href)}
                        <li>
                            <Anchor href={contact.href} emboss
                                >{contact.label}<IconBundle
                                    name={contact.icon}
                                /></Anchor
                            >
                        </li>
                    {/each}
                </ul>
            </section>
        </main>

        <footer>
            <p>
                This site is covered by the Sedaia Designs <Anchor
                    href="https://www.sedaia-designs.org/privacy-policy/web"
                    >Privacy Policy</Anchor
                > and <Anchor
                    href="https://www.sedaia-designs.org/terms-and-conditions"
                    >Terms and Conditions</Anchor
                >.
            </p>
        </footer>
    </div>
</div>

<RenderModal bind:this={modal} />

<style lang="scss">
    @use 'mixins';

    .portfolio {
        // The portfolio's own palette, shared with its components
        --portfolio-background: hsl(307 5% 13%);
        --portfolio-surface-1: hsl(300 20% 10%);
        --portfolio-surface-2: hsl(306 20% 20%);
        --portfolio-tech-surface: hsl(316 55% 12%);
        --portfolio-line: hsl(336 67% 87%);
        --portfolio-highlight: hsl(269 95% 93%);
        --portfolio-accent: hsl(335 90% 73%);

        isolation: isolate;
        min-height: 100vh;
        padding-block: 5rem;
        padding-inline: 1rem;
        background-color: var(--portfolio-background);

        // The render collage, scrolling behind the content
        &::before,
        &::after {
            content: '';
            position: fixed;
            inset: 0;
            pointer-events: none;
        }

        &::before {
            z-index: 0;
            background-color: var(--portfolio-background);
            background-image: url('/images/portfolio/render-collage.avif');
            background-repeat: repeat-x;
            background-position: 0 center;
            animation: collage-scroll 120s linear infinite;

            @media (prefers-reduced-motion) {
                animation: none;
            }
        }

        // The blur over the collage while the content is shown
        &::after {
            z-index: 1;
            background-color: hsl(307 26% 13% / 10%);
            backdrop-filter: blur(15px);
            transition-property: opacity;
        }

        &.show-renders::after,
        &.show-renders .container {
            opacity: 0;
        }
    }

    @keyframes collage-scroll {
        to {
            background-position: -4752px center;
        }
    }

    .container {
        position: relative;
        z-index: 2;
        max-width: 1020px;
        margin: 0 auto;
        overflow: hidden;
        border-radius: 1rem;
        background-color: var(--portfolio-surface-1);
        box-shadow: var(--shadow-xl);
        transition-property: opacity;

        // Anchor renders the links, so they are reached with :global
        :global(a.link) {
            color: var(--portfolio-line);
            font-weight: var(--font-weight-semibold);
            text-decoration: none;
            box-shadow: 0 0 inset var(--portfolio-line);
            transition-property: color, box-shadow;

            &:hover {
                color: var(--portfolio-highlight);
                box-shadow: 0 -2px inset var(--portfolio-highlight);
            }
        }
    }

    .site-moved {
        --bar: hsl(0 40% 60%);

        margin-inline: 1.5rem;
        padding: 3rem 1.5rem;
        border-bottom-left-radius: 1rem;
        border-bottom-right-radius: 1rem;
        background-image: linear-gradient(
            to top,
            var(--bar) 0,
            var(--bar) 10px,
            hsl(0 40% 20%) 10px,
            hsl(0 40% 20% / 50%)
        );

        h2 {
            margin-top: 0;
        }
    }

    .top-nav {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
        margin: 1rem 1.5rem;
        padding: 0.75rem 1.5rem;
        border-radius: 0.5rem;
        font-size: var(--text-lg);
        background-color: var(--portfolio-surface-2);
        box-shadow: var(--shadow-inner);

        :global(a.link) {
            font-weight: var(--font-weight-normal);
        }

        ul {
            @include mixins.list-reset;

            display: flex;
        }

        li {
            padding-inline: 1rem;
            border-left: 2px solid var(--portfolio-line);

            &:first-child {
                border-left: 0;
            }

            &:last-child {
                padding-right: 0;
            }
        }
    }

    header,
    section {
        padding: 3rem;
        border-bottom: 1px solid var(--portfolio-line);
    }

    header {
        // Contain the floated photo
        display: flow-root;

        h1 {
            margin-top: 0;
            font-size: var(--text-4xl);
        }
    }

    .subtitle {
        color: var(--portfolio-highlight);
        font-size: var(--text-2xl);
    }

    .about-image {
        float: right;
        max-width: 100%;
        height: auto;
        margin: 0 0 1rem 1.5rem;
        border: 0.3rem solid var(--portfolio-background);
        border-radius: 1rem;
        box-shadow: var(--shadow-lg);
    }

    section h2 {
        margin-top: 0;
    }

    .tech-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr));
        gap: 1rem;
    }

    .tech-list {
        padding: 1rem;
        border-radius: 1rem;
        background-color: var(--portfolio-tech-surface);
        box-shadow: var(--shadow-lg);

        h3 {
            margin: 0;
            padding-bottom: 0.75rem;
            border-bottom: 1px solid var(--portfolio-line);
        }

        ul {
            margin: 0.75rem 0 0;
            padding-left: 1rem;
        }
    }

    .render-placeholder {
        aspect-ratio: 16 / 9;
        margin-block: 1rem;
    }

    .contact-links {
        @include mixins.list-reset;

        display: flex;
        flex-wrap: wrap;
        gap: 1rem;
        margin-top: 0.75rem;
    }

    footer {
        padding: 1.25rem 3rem;
        font-size: var(--text-sm);
        text-align: center;
        opacity: 0.8;

        p {
            margin: 0;
        }
    }

    @media (width < 40rem) {
        .portfolio {
            padding-inline: 0.5rem;
        }

        header,
        section {
            padding: 2rem 1.25rem;
        }

        .site-moved,
        .top-nav {
            margin-inline: 0.75rem;
        }

        .about-image {
            float: none;
            display: block;
            margin: 0 auto 1.5rem;
        }

        footer {
            padding-inline: 1.25rem;
        }
    }
</style>
