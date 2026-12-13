import { Title } from '@solidjs/meta';
import { createMemo, For, Show, useContext } from 'solid-js';
import { listReleaseProjects } from '~/api';
import { canManageProjects } from '~/lib/releases/settings';
import { SessionContext } from '~/lib/session';
import { paths } from '~/router';
import ProjectCard from '~/components/releases/projects/ProjectCard';

/** The Releases page: one card per downloadable project, and New project for sudoers. */
export default function ReleaseProjects() {
    const projects = createMemo(() => listReleaseProjects());
    const session = useContext(SessionContext);
    const manager = () => canManageProjects(session?.session().role);

    return (
        <article id={'releaseDashboard'}>
            <Title>Releases - Sedaia Admin</Title>
            <header class={'release-projects-header'}>
                <h2>Releases</h2>
                <Show when={manager()}>
                    <a
                        class={'button'}
                        href={String(paths.dashboard.releases.create())}
                    >
                        New project
                    </a>
                </Show>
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
