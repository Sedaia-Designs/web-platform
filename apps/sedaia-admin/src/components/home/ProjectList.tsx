import { createMemo, Errored, For, Loading, Show } from 'solid-js';
import { listReleaseProjects, releaseErrorMessage } from '~/api';
import { paths } from '~/router';

/**
 * The projects the user can manage, each linking to its releases. It loads and fails on its own,
 * so the rest of the home page stays usable without it.
 */
export default function ProjectList() {
    return (
        <Errored
            fallback={(error, reset) => (
                <div class={'home-note'} role={'alert'}>
                    <p>{releaseErrorMessage(error())}</p>
                    <button
                        type={'button'}
                        class={'button'}
                        onClick={() => reset()}
                    >
                        Try again
                    </button>
                </div>
            )}
        >
            <Loading fallback={<p class={'home-note'}>Loading projects…</p>}>
                <ManagedProjects />
            </Loading>
        </Errored>
    );
}

function ManagedProjects() {
    const projects = createMemo(async () =>
        (await listReleaseProjects()).filter((project) => project.canManage),
    );

    return (
        <Show
            when={projects().length > 0}
            fallback={
                <p class={'home-note'}>You don't manage any projects yet.</p>
            }
        >
            <ul class={'home-projects'}>
                <For each={projects()}>
                    {(project) => (
                        <li>
                            <a
                                href={String(
                                    paths.dashboard.releases(project.slug)(),
                                )}
                            >
                                <span class={'project-name'}>
                                    {project.name}
                                </span>
                                <Show when={project.targetSoftware}>
                                    {(software) => (
                                        <span class={'project-software'}>
                                            {software()}
                                        </span>
                                    )}
                                </Show>
                            </a>
                        </li>
                    )}
                </For>
            </ul>
        </Show>
    );
}
