<script lang="ts">
    interface Project {
        name: string;
        description: string;
        href: string;
        /** Extra search terms that do not appear in the name or description */
        tags: string;
    }

    const projects: Project[] = [
        {
            name: 'Sakura Character Rig',
            description:
                'Learn the character rig, its controls, and its release history.',
            href: '/sacr/',
            tags: 'sacr samr blender character rig animation minecraft',
        },
        {
            name: 'Blender Dev',
            description:
                'Build, run, and debug Blender extensions from PyCharm.',
            href: '/blender-dev/',
            tags: 'blender development pycharm intellij plugin debugging kotlin',
        },
        {
            name: 'Sakura Rig Utilities',
            description:
                'Install and use the Blender extension for Sakura rig workflows.',
            href: '/rig-utilities/',
            tags: 'sedaia rig interfaces blender extension rig manager skins',
        },
    ];

    let query = $state('');

    const matches = $derived.by(() => {
        const value = query.trim().toLowerCase();
        if (!value) return projects;
        return projects.filter((project) =>
            `${project.name} ${project.description} ${project.tags}`
                .toLowerCase()
                .includes(value),
        );
    });
</script>

<section class="project-finder" aria-labelledby="projects">
    <div class="project-finder__heading">
        <div>
            <p class="project-finder__eyebrow">Project directory</p>
            <h2 id="projects">Projects</h2>
        </div>
        <label>
            <span class="sr-only">Filter projects</span>
            <input
                type="search"
                bind:value={query}
                placeholder="Filter projects…"
            />
        </label>
    </div>
    <div class="project-finder__grid" aria-live="polite">
        {#each matches as project, index (project.href)}
            <a class="project-card" href={project.href}>
                <span class="project-card__number"
                    >{String(index + 1).padStart(2, '0')}</span
                >
                <h3>{project.name}</h3>
                <p>{project.description}</p>
                <span class="project-card__link"
                    >Open docs <span aria-hidden="true">→</span></span
                >
            </a>
        {:else}
            <p class="project-finder__empty">No projects match that filter.</p>
        {/each}
    </div>
</section>

<style>
    .project-finder__heading {
        display: flex;
        flex-wrap: wrap;
        align-items: end;
        justify-content: space-between;
        gap: 1rem 1.5rem;
        margin-bottom: 1.5rem;
    }

    .project-finder__heading h2 {
        margin: 0;
    }

    .project-finder__eyebrow {
        margin: 0 0 0.3rem;
        color: var(--sl-color-accent);
        font-size: 0.72rem;
        font-weight: 800;
        letter-spacing: 0.16em;
        text-transform: uppercase;
    }

    .project-finder input {
        width: min(19rem, 100%);
        margin: 0;
        padding: 0.65rem 0.9rem;
        border: 1px solid var(--sl-color-gray-5);
        border-radius: 0.6rem;
        background: var(--sl-color-bg);
        color: var(--sl-color-white);
        font: inherit;
    }

    .project-finder input:focus-visible {
        outline: 2px solid var(--sl-color-accent);
        outline-offset: 2px;
    }

    .project-finder__grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(13rem, 1fr));
        gap: 1rem;
        margin: 0;
    }

    .project-card {
        display: flex;
        min-height: 13rem;
        flex-direction: column;
        margin: 0;
        padding: 1.25rem;
        border: 1px solid var(--sl-color-hairline);
        border-radius: 0.8rem;
        background: var(--sl-color-bg-sidebar);
        color: var(--sl-color-white);
        text-decoration: none;
        transition:
            border-color 150ms ease,
            transform 150ms ease;
    }

    .project-card:hover,
    .project-card:focus-visible {
        border-color: var(--sl-color-accent);
        transform: translateY(-0.2rem);
    }

    @media (prefers-reduced-motion: reduce) {
        .project-card {
            transition: border-color 150ms ease;
        }

        .project-card:hover,
        .project-card:focus-visible {
            transform: none;
        }
    }

    .project-card__number {
        color: var(--sl-color-accent);
        font: 700 0.72rem / 1 var(--sl-font-mono);
        letter-spacing: 0.12em;
    }

    .project-card h3 {
        margin: 2rem 0 0.5rem;
        font-size: 1.2rem;
    }

    .project-card p {
        margin: 0;
        color: var(--sl-color-gray-2);
        font-size: 0.9rem;
    }

    .project-card__link {
        margin-top: auto;
        padding-top: 1rem;
        color: var(--sl-color-accent);
        font-size: 0.85rem;
        font-weight: 700;
    }

    .project-finder__empty {
        grid-column: 1 / -1;
        margin: 0;
        padding: 2.5rem;
        border: 1px dashed var(--sl-color-gray-5);
        border-radius: 0.8rem;
        text-align: center;
    }
</style>
