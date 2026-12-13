import { For, Show } from 'solid-js';
import type { ReleaseProjectResponse } from '~/types';
import { paths } from '~/router';

/**
 * One project on the Releases page: its name, linking to its release list, and for each branch
 * its Latest release and how many releases are drafts or scheduled.
 */
export default function ProjectCard(props: {
    project: ReleaseProjectResponse;
}) {
    const headingId = () => `release-project-${props.project.slug}`;

    return (
        <section class={'release-project-card'} aria-labelledby={headingId()}>
            <header>
                <h3 id={headingId()}>
                    <a
                        href={String(
                            paths.dashboard.releases(props.project.slug)(),
                        )}
                    >
                        {props.project.name}
                    </a>
                </h3>
                <Show when={props.project.targetSoftware}>
                    {(software) => (
                        <span class={'target-software'}>{software()}</span>
                    )}
                </Show>
            </header>
            <table class={'project-branches'}>
                <thead>
                    <tr>
                        <th scope={'col'}>Branch</th>
                        <th scope={'col'}>Latest</th>
                        <th scope={'col'}>Drafts</th>
                        <th scope={'col'}>Scheduled</th>
                    </tr>
                </thead>
                <tbody>
                    <For each={props.project.branches}>
                        {(branch) => (
                            <tr>
                                <th scope={'row'} title={branch.description}>
                                    <span class={'branch-prefix'}>
                                        {branch.prefix}
                                    </span>{' '}
                                    {branch.key}
                                </th>
                                <td class={'latest'}>
                                    <Show
                                        when={branch.latest}
                                        fallback={
                                            <span class={'none'}>None</span>
                                        }
                                    >
                                        {(latest) =>
                                            `${branch.prefix}${latest().version}`
                                        }
                                    </Show>
                                </td>
                                <td
                                    class={'count'}
                                    data-state={'draft'}
                                    data-zero={branch.drafts === 0}
                                >
                                    {branch.drafts}
                                </td>
                                <td
                                    class={'count'}
                                    data-state={'scheduled'}
                                    data-zero={branch.scheduled === 0}
                                >
                                    {branch.scheduled}
                                </td>
                            </tr>
                        )}
                    </For>
                </tbody>
            </table>
        </section>
    );
}
