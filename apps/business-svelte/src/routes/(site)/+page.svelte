<script lang="ts">
    import HomeHeader from '#lib/components/home/HomeHeader.svelte';
    import Anchor from '#lib/components/routing/Anchor.svelte';
    import { contactLinks } from '#lib/content/links.ts';
    import RenderShowcase from '#lib/components/home/RenderShowcase.svelte';
    import { cdnUrl } from '#lib/cdn.ts';

    const webServices = [
        {
            title: 'Full frontend development',
            description:
                'A bespoke web frontend designed and built for your project, using SvelteKit for responsive, static pages, and SolidJS for interactive Web Applications.',
        },
        {
            title: 'Frontend web components',
            description:
                'Smaller, reactive components built in whatever framework your project needs.',
        },
    ];

    const webStack = [
        {
            name: 'Svelte / SvelteKit',
            link: 'https://svelte.dev/',
        },
        {
            name: 'SolidJS V2',
            link: 'https://www.solidjs.com/',
        },
        {
            name: 'TypeScript',
            link: 'https://www.typescriptlang.org/',
        },
        {
            name: 'SCSS',
            link: 'https://sass-lang.com/',
        },
        {
            name: 'Kotlin',
            link: 'https://kotlinlang.org/',
        },
        {
            name: 'Ktor',
            link: 'https://ktor.io/',
        },
    ];

    const artServices = [
        {
            title: 'Renders',
            description:
                'Your ideas rendered with Minecraft as the base medium.',
        },
        {
            title: 'Blender assets',
            description:
                'Beautiful, optimized voxel assets for Blender, exportable to other software.',
        },
    ];

    const artImage =
        '/creations/2026/renders/sherese-camping-with-friends/preview.webp';

    const projects = [
        {
            kind: 'PyCharm plugin',
            title: 'Blender Development for PyCharm',
            description:
                'A PyCharm plugin that gives Blender extension developers integration with PyCharm.',
            features: [
                'Integrated Blender downloader',
                'Debugger integration',
                'Automatic linter stub setup',
            ],
            image: '/images/headers/blender-dev-thumbnail.avif',
            href: '/products/plugins/blender-development',
            action: 'View the plugin',
        },
        {
            kind: 'Blender asset',
            title: "Sakura's Character Rig",
            description:
                'SACR is an advanced, customizable, and lightweight Minecraft character rig for Blender.',
            features: [
                'Mesh-deform based animation rig',
                'Compatible with Blender 5.X',
                'Runs on lower end systems',
            ],
            image: '/images/headers/sr-gui-preview.avif',
            href: '/products/assets/sakura-character-rig',
            action: 'View the rig',
        },
    ];

    const techStacks = [
        {
            title: 'Web',
            items: [
                { label: 'Svelte', href: 'https://svelte.dev/' },
                { label: 'SolidJS', href: 'https://www.solidjs.com/' },
                {
                    label: 'TypeScript',
                    href: 'https://www.typescriptlang.org/docs/',
                },
                { label: 'SCSS', href: 'https://sass-lang.com/' },
                {
                    label: 'HTML/CSS',
                    href: 'https://developer.mozilla.org/en-US/docs/Web/',
                },
            ],
        },
        {
            title: 'Backend & tools',
            items: [
                { label: 'Kotlin', href: 'https://kotlinlang.org/' },
                { label: 'Ktor', href: 'https://ktor.io/' },
                { label: 'Python 3', href: 'https://www.python.org/' },
            ],
        },
        {
            title: '3D',
            items: [
                { label: 'Blender', href: 'https://blender.org' },
                {
                    label: 'Blender Python API',
                    href: 'https://docs.blender.org/api/current/index.html',
                },
            ],
        },
    ];

    const [primaryContact, ...otherContacts] = contactLinks;
</script>

<svelte:head>
    <title>Sedaia Designs</title>
    <meta
        name="description"
        content="Sedaia Designs is the freelance studio of Sakura Sedaia: Minecraft style 3D art, web frontends, and Blender extension development."
    />
</svelte:head>

<HomeHeader />

<section id="services" class="column" aria-labelledby="services-title">
    <h2 id="services-title" class="centered">Two crafts, one studio</h2>
    <div class="crafts">
        <article class="craft">
            <div>
                <p class="eyebrow">For your project</p>
                <h3>Web development</h3>
            </div>
            <ul class="service-list">
                {#each webServices as service (service.title)}
                    <li>
                        <h4>{service.title}</h4>
                        <p>{service.description}</p>
                    </li>
                {/each}
            </ul>
            <ul class="chips" aria-label="Web stack">
                {#each webStack as tech (tech.link)}
                    <li>
                        <Anchor class="chip" href={tech.link} emboss>
                            {tech.name}<span aria-hidden="true">↗</span>
                        </Anchor>
                    </li>
                {/each}
            </ul>
        </article>

        <article class="craft craft-image">
            <img src={cdnUrl(artImage)} alt="" loading="lazy" />
            <div class="craft-body">
                <div>
                    <p class="eyebrow">For your world</p>
                    <h3>3D art</h3>
                </div>
                <ul class="service-list">
                    {#each artServices as service (service.title)}
                        <li>
                            <h4>{service.title}</h4>
                            <p>{service.description}</p>
                        </li>
                    {/each}
                </ul>
            </div>
        </article>
    </div>
</section>

<section id="software" class="column" aria-labelledby="software-title">
    <h2 id="software-title">Software projects</h2>
    <div class="projects">
        {#each projects as project (project.href)}
            <article class="project">
                <img src={cdnUrl(project.image)} alt="" loading="lazy" />
                <div class="project-body">
                    <p class="eyebrow">{project.kind}</p>
                    <h3>{project.title}</h3>
                    <p>{project.description}</p>
                    <ul>
                        {#each project.features as feature (feature)}
                            <li>{feature}</li>
                        {/each}
                    </ul>
                    <Anchor href={project.href}>
                        {project.action} <span aria-hidden="true">→</span>
                    </Anchor>
                </div>
            </article>
        {/each}
    </div>
</section>

<section id="renders" aria-labelledby="renders-title">
    <div class="column section-heading">
        <h2 id="renders-title">Latest renders</h2>
        <Anchor href="/creations/renders">
            View the full gallery <span aria-hidden="true">→</span>
        </Anchor>
    </div>
    <RenderShowcase />
</section>

<section id="about" class="column about" aria-labelledby="about-title">
    <h2 id="about-title">About Sakura</h2>
    <div class="about-body">
        <div class="background">
            <p class="lead-in">
                A multi-disciplinary technician, voxel artist, and software
                engineer, building since 2017.
            </p>
            <p>
                It started with HTML in high school and <Anchor
                    href="https://blender.org">Blender</Anchor
                > on my first PC in 2014. Today it spans reactive web apps, custom
                tooling in Python and Kotlin, and a hands-on background as an automotive
                and asset recovery technician.
            </p>
        </div>
        <dl class="stack">
            {#each techStacks as stack (stack.title)}
                <div>
                    <dt class="eyebrow">{stack.title}</dt>
                    <dd>
                        {#each stack.items as item, i (item.label)}
                            {#if i > 0}
                                <!-- Svelte trims spaces at the edges of an element, so the leading space is an expression -->
                                <!-- eslint-disable-next-line svelte/no-useless-mustaches -->
                                <span aria-hidden="true">{' -'}</span>
                            {/if}
                            <Anchor href={item.href}>{item.label}</Anchor>
                        {/each}
                    </dd>
                </div>
            {/each}
        </dl>
    </div>
</section>

<section id="contact" class="column contact" aria-labelledby="contact-title">
    <div>
        <h2 id="contact-title">Like what you see?</h2>
        <p>Email, Discord, or Telegram. Whatever's easiest for you.</p>
    </div>
    <ul class="contact-links">
        <li>
            <Anchor class="primary" href={primaryContact.href}>
                {primaryContact.label} me
            </Anchor>
        </li>
        {#each otherContacts as contact (contact.href)}
            <li>
                <Anchor class="secondary" href={contact.href} emboss>
                    {contact.label}
                </Anchor>
            </li>
        {/each}
    </ul>
</section>

<style lang="scss">
    @use 'mixins';

    $outline: hsl(302 93% 78% / 30%);
    $divider: hsl(302 93% 78% / 20%);

    .column {
        @include mixins.section-column;
    }

    section {
        padding-block: 3.5rem;

        h2 {
            margin: 0 0 2rem;
            font-size: var(--text-4xl);
        }
    }

    #services {
        padding-top: 5rem;
    }

    .centered {
        text-align: center;
    }

    .eyebrow {
        margin: 0 0 0.5rem;
    }

    // Two crafts: one panel per discipline
    .crafts {
        display: grid;
        grid-template-columns: repeat(
            auto-fit,
            minmax(min(100%, 27.5rem), 1fr)
        );
        gap: 1.5rem;
    }

    .craft {
        display: flex;
        flex-direction: column;
        gap: 1.5rem;
        padding: 2.25rem;
        border-radius: var(--radius-3xl);
        background-color: var(--color-surface-1);
        box-shadow:
            0 -0.5px 0 inset $outline,
            0 0.5px 0 inset $outline;

        h3 {
            margin: 0;
            font-size: var(--text-3xl);
        }
    }

    .craft-image {
        position: relative;
        min-height: 32rem;
        padding: 0;
        overflow: hidden;

        img {
            position: absolute;
            inset: 0;
            width: 100%;
            height: 100%;
            object-fit: cover;
        }

        // Darken the lower part of the render so the copy stays readable
        &::after {
            content: '';
            position: absolute;
            inset: 0;
            background: linear-gradient(
                to top,
                hsl(240 4% 10% / 95%) 35%,
                hsl(240 4% 10% / 40%) 75%,
                hsl(240 4% 10% / 20%)
            );
        }
    }

    .craft-body {
        position: relative;
        z-index: 1;
        display: flex;
        flex-direction: column;
        gap: 1.5rem;
        margin-top: auto;
        padding: 2.25rem;
    }

    .service-list {
        @include mixins.list-reset;

        li + li {
            margin-top: 1rem;
            padding-top: 1rem;
            border-top: 1px solid $divider;
        }

        h4 {
            margin: 0 0 0.25rem;
            font-size: var(--text-xl);
        }

        p {
            margin: 0;
            color: var(--color-text-1);
        }
    }

    .chips {
        @include mixins.list-reset;
        margin-top: auto;
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;

        // Each chip is an embossed Anchor (the glass button from app.scss) shrunk to tag size.
        // Anchor renders the <a>, so its class is reached with :global; a plain `.chip` or
        // `.button` selector here is scoped to this page and never matches it.
        :global(.chip) {
            gap: 0.3rem;
            min-height: 2.25rem;
            padding-inline: 0.875rem;
            font-size: var(--text-sm);
        }
    }

    // Software projects: full-width rows, image side alternating
    .projects {
        display: flex;
        flex-direction: column;
        gap: 3rem;
    }

    .project {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 2.5rem;

        &:nth-child(even) {
            flex-direction: row-reverse;
        }

        img {
            flex: 1 1 26rem;
            min-width: 0;
            aspect-ratio: 16 / 9;
            object-fit: cover;
            border-radius: var(--radius-2xl);
            background-color: var(--color-surface-1);
        }
    }

    .project-body {
        flex: 1 1 22rem;

        h3 {
            margin: 0 0 0.75rem;
            font-size: var(--text-3xl);
        }

        p {
            margin: 0 0 1rem;
            color: var(--color-text-1);
        }

        ul {
            margin: 0 0 1.5rem;
            padding-inline-start: 1.25rem;
            color: var(--color-text-1);
        }
    }

    // Latest renders: heading in the column, strip full-bleed below it
    #renders {
        padding-bottom: 2rem;

        h2 {
            margin: 0;
        }
    }

    .section-heading {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        justify-content: space-between;
        gap: 0.5rem 1.5rem;
    }

    // About: heading column on the left, story and stack on the right
    .about {
        display: flex;
        flex-wrap: wrap;
        gap: 2rem 4rem;

        h2 {
            flex: 1 1 18rem;
            margin: 0;
        }
    }

    .about-body {
        flex: 999 1 36rem;
        min-width: 0;
        display: flex;
        flex-wrap: wrap;
        gap: 2rem 3rem;
    }

    .background {
        flex: 2 1 22rem;
        color: var(--color-text-1);

        p {
            margin: 0 0 1rem;
        }

        .lead-in {
            color: var(--color-text-0);
            font-size: var(--text-xl);
        }
    }

    .stack {
        flex: 1 1 14rem;
        margin: 0;
        display: grid;
        align-content: start;
        gap: 1rem;

        dd {
            margin: 0.25rem 0 0;

            // Anchor renders the links, so they are reached with :global
            :global(.link) {
                color: var(--color-text-0);
            }
        }
    }

    // Contact: a rounded band with the actions on the right
    .contact {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 1.5rem;
        margin-block: 3.5rem 5rem;
        padding: 3.5rem 2.5rem;
        border-radius: var(--radius-3xl);
        background-color: var(--color-surface-2);
        box-shadow:
            0 -0.5px 0 inset $outline,
            0 0.5px 0 inset $outline;

        h2 {
            margin: 0 0 0.5rem;
        }

        p {
            margin: 0;
            color: var(--color-text-1);
        }
    }

    .contact-links {
        @include mixins.list-reset;
        display: flex;
        flex-wrap: wrap;
        gap: 0.75rem;

        // Anchor renders the links, so they are reached with :global
        :global(.primary) {
            @include mixins.accent-button;
        }

        :global(.secondary) {
            min-height: 3rem;
            padding-inline: 1.5rem;
        }
    }

    @media (width < 40rem) {
        .craft,
        .craft-body {
            padding: 1.5rem;
        }

        .contact {
            padding: 2rem 1.25rem;
        }
    }
</style>
