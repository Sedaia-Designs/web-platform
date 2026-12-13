import { Title } from '@solidjs/meta';
import { createMemo, For } from 'solid-js';
import { listReleaseProjects } from '~/api';
import ProjectCard from '~/components/releases/projects/ProjectCard';

/** The Releases page: one card per downloadable project. */
export default function ReleaseProjects() {
    const projects = createMemo(() => listReleaseProjects());

    return (
        <article id={'releaseDashboard'}>
            <Title>Releases - Sedaia Admin</Title>
            <header class={'release-projects-header'}>
                <h2>Releases</h2>
            </header>
            <div class={'release-projects'}>
                <For
                    each={projects()}
                    fallback={<p class={'empty'}>No projects yet.</p>}
                >
                    {(project) => <ProjectCard project={project} />}
                </For>
            </div>
        </article>
    );
}
