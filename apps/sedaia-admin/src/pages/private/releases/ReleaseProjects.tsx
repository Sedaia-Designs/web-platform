import { Title } from '@solidjs/meta';
import { createMemo, For, Show, useContext } from 'solid-js';
import { listReleaseProjects } from '~/api';
import { canManageProjects } from '~/lib/releases/settings';
import { SessionContext } from '~/lib/session';
import { paths } from '~/router';
import ProjectCard from '~/components/releases/projects/ProjectCard';
import { Anchor } from '@sedaia/ui/solid';

/** The Releases page: one card per downloadable project, and New project for sudoers. */
export default function ReleaseProjects() {
    const projects = createMemo(() => listReleaseProjects());
    const session = useContext(SessionContext);
    const manager = () => canManageProjects(session?.session().role);

    return (
        <article id={'releaseDashboard'}>
            <Title>Releases - Sedaia Admin</Title>
            <header class={'page-header release-projects-header'}>
                <hgroup>
                    <h1>Releases</h1>
                    <p>The projects people can download, and their releases.</p>
                </hgroup>
                <Show when={manager()}>
                    <Anchor
                        href={String(paths.dashboard.releases.create())}
                        emboss={true}
                    >
                        New Project
                    </Anchor>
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
