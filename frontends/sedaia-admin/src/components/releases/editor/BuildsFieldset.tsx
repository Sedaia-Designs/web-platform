import { createRequest } from '@sedaia/api/solid';
import { createSignal, For, Show } from 'solid-js';
import { orderBuilds } from '~/api';
import { canAddBuild, moveBuild } from '~/lib/releases/editor';
import type {
    ReleaseBuild,
    ReleaseProjectResponse,
    ReleaseResponse,
} from '~/types';
import { RefusalMessage } from './BuildFile';
import BuildRow from './BuildRow';
import NewBuildRow from './NewBuildRow';

/**
 * The release editor's builds, each saved on its own rather than with the release's Save: one row
 * per build with its fields, file and actions, in display order. A multi-build project's rows can
 * be added and moved up and down; a single-build project's one build has no key, and its row to
 * add it shows by itself while the release has none.
 */
export default function BuildsFieldset(props: {
    project: ReleaseProjectResponse;
    /** The saved release, or none for a new one, which has no builds yet. */
    release: ReleaseResponse | undefined;
    /** The builds as last answered, in display order, deleted ones included. */
    builds: readonly ReleaseBuild[];
    /** Called with the release each build write answers. */
    onRelease: (release: ReleaseResponse) => void;
    /** Whether the builds only show: no adding, moving, saving, uploading, publishing or deleting. */
    readOnly?: boolean;
}) {
    const [adding, setAdding] = createSignal(false);
    const reorder = createRequest((id: string, ids: string[]) =>
        orderBuilds(id, ids),
    );

    const state = () => props.release?.state ?? 'draft';
    const canAdd = () =>
        props.release !== undefined && !props.readOnly && canAddBuild(state());
    // A single-build release with no build shows the row to add it without being asked
    const showNew = () =>
        canAdd() &&
        (adding() || (!props.project.multiBuild && props.builds.length === 0));
    const prefix = () =>
        props.project.branches.find((b) => b.key === props.release?.branchKey)
            ?.prefix ?? '';

    function answered(release: ReleaseResponse) {
        props.onRelease(release);
    }

    async function move(index: number, delta: -1 | 1) {
        const release = props.release;
        if (release === undefined || reorder.pending()) return;
        const ids = moveBuild(
            props.builds.map((b) => b.id),
            index,
            delta,
        );
        if (ids === undefined) return;
        const result = await reorder.run(release.id, ids);
        if (result) answered(result);
    }

    return (
        <fieldset class={'release-builds'}>
            <legend>Builds</legend>
            <Show
                when={props.release}
                fallback={
                    <p class={'field-note'}>
                        {props.readOnly
                            ? 'This release has no builds.'
                            : 'Builds can be added once the release is saved.'}
                    </p>
                }
            >
                {(release) => (
                    <>
                        <Show when={reorder.error()}>
                            {(cause) => <RefusalMessage error={cause()} />}
                        </Show>
                        <ol class={'build-rows'}>
                            <For
                                each={props.builds}
                                keyed={(build) => build.id}
                            >
                                {(build, index) => (
                                    <BuildRow
                                        releaseId={release().id}
                                        releaseState={state()}
                                        build={build()}
                                        multiBuild={props.project.multiBuild}
                                        first={index() === 0}
                                        last={
                                            index() === props.builds.length - 1
                                        }
                                        ordering={reorder.pending()}
                                        readOnly={props.readOnly}
                                        onMove={(delta) =>
                                            void move(index(), delta)
                                        }
                                        onRelease={answered}
                                    />
                                )}
                            </For>
                            <Show when={showNew()}>
                                <NewBuildRow
                                    releaseId={release().id}
                                    multiBuild={props.project.multiBuild}
                                    fileNameTemplate={
                                        props.project.fileNameTemplate
                                    }
                                    prefix={prefix()}
                                    version={release().version}
                                    onRelease={(result) => {
                                        setAdding(false);
                                        answered(result);
                                    }}
                                    onCancel={
                                        props.project.multiBuild ||
                                        props.builds.length > 0
                                            ? () => setAdding(false)
                                            : undefined
                                    }
                                />
                            </Show>
                        </ol>
                        <Show when={props.builds.length === 0 && !showNew()}>
                            <p class={'field-note'}>
                                This release has no builds.
                            </p>
                        </Show>
                        <Show
                            when={
                                props.project.multiBuild &&
                                canAdd() &&
                                !adding()
                            }
                        >
                            <button
                                type={'button'}
                                class={'button add-build'}
                                onClick={() => setAdding(true)}
                            >
                                Add build
                            </button>
                        </Show>
                        <Show when={state() === 'scheduled' && !props.readOnly}>
                            <p class={'field-note'}>
                                Unschedule the release to add builds or replace
                                their files.
                            </p>
                        </Show>
                    </>
                )}
            </Show>
        </fieldset>
    );
}
