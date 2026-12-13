import { For, Show } from 'solid-js';
import { formatBytes } from '~/lib/releases';
import type { ReleaseBuild } from '~/types';

/** How a build's file stands, for its row. */
function buildState(build: ReleaseBuild): string {
    if (build.deleteAfter !== null) return 'Deleting';
    if (build.published) return 'Published';
    if (build.uploaded) return 'Uploaded';
    return 'No file';
}

/**
 * The release editor's builds, read-only for now: each build's label, key (for a multi-build
 * project), file name, size and state, in display order. Adding, uploading and publishing builds
 * comes with the builds step of the release plan.
 */
export default function BuildsFieldset(props: {
    builds: readonly ReleaseBuild[];
    multiBuild: boolean;
    /** Whether the release is saved; a new one has no builds yet. */
    saved: boolean;
}) {
    return (
        <fieldset class={'release-builds'}>
            <legend>Builds</legend>
            <Show
                when={props.builds.length > 0}
                fallback={
                    <p class={'field-note'}>
                        {props.saved
                            ? 'This release has no builds yet.'
                            : 'Builds can be added once the release is saved.'}
                    </p>
                }
            >
                <table class={'build-table'}>
                    <thead>
                        <tr>
                            <th scope={'col'}>Build</th>
                            <Show when={props.multiBuild}>
                                <th scope={'col'}>Key</th>
                            </Show>
                            <th scope={'col'}>File</th>
                            <th scope={'col'}>Size</th>
                            <th scope={'col'}>State</th>
                        </tr>
                    </thead>
                    <tbody>
                        <For each={props.builds}>
                            {(build) => (
                                <tr data-state={buildState(build)}>
                                    <th
                                        scope={'row'}
                                        title={build.notes ?? undefined}
                                    >
                                        {build.label}
                                    </th>
                                    <Show when={props.multiBuild}>
                                        <td>
                                            <code>{build.buildKey}</code>
                                        </td>
                                    </Show>
                                    <td>
                                        <code>{build.fileName}</code>
                                    </td>
                                    <td>
                                        {build.sizeBytes === null
                                            ? '–'
                                            : formatBytes(build.sizeBytes)}
                                    </td>
                                    <td>{buildState(build)}</td>
                                </tr>
                            )}
                        </For>
                    </tbody>
                </table>
            </Show>
            <p class={'field-note'}>
                Adding, uploading and publishing builds isn't available in the
                editor yet.
            </p>
        </fieldset>
    );
}
