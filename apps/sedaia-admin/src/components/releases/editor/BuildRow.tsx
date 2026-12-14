import { createRequest } from '@sedaia/api/solid';
import { createMemo, createSignal, Show } from 'solid-js';
import { deleteBuild, patchBuild, publishBuild, restoreBuild } from '~/api';
import { now } from '~/lib/clock';
import { localDateTime } from '~/lib/dates';
import {
    BUILD_STATE_NAMES,
    buildChanges,
    buildForm,
    buildFrozen,
    buildLocked,
    buildState,
    canPublishBuild,
    canRestoreBuild,
    type BuildForm,
} from '~/lib/releases/editor';
import type { ReleaseBuild, ReleaseResponse, ReleaseState } from '~/types';
import BuildFields from './BuildFields';
import BuildFile, { RefusalMessage } from './BuildFile';

const sameForm = (a: BuildForm, b: BuildForm) =>
    a.buildKey === b.buildKey &&
    a.label === b.label &&
    a.notes === b.notes &&
    a.fileName === b.fileName;

/** An action waiting for its confirmation in the row. */
type Confirming = 'publish' | 'delete';

/**
 * One saved build in the release editor: its fields, saved on their own with **Save build**
 * against the build's own `updatedAt`, its file, up and down buttons, and Publish build (a draft
 * build in a live release), Delete or Restore, each confirmed in the row. The key, file name and
 * file lock once it's published or the release is scheduled.
 */
export default function BuildRow(props: {
    releaseId: string;
    releaseState: ReleaseState;
    build: ReleaseBuild;
    multiBuild: boolean;
    /** Whether it's the first or last row, whose up or down button is disabled. */
    first: boolean;
    last: boolean;
    /** Whether a reorder is running; the arrows hold still meanwhile. */
    ordering: boolean;
    /** Whether the row only shows: no fields to edit, file, order or actions. */
    readOnly?: boolean;
    onMove: (delta: -1 | 1) => void;
    /** Called with the release each write answers. */
    onRelease: (release: ReleaseResponse) => void;
}) {
    const formId = () => `build-${props.build.id}`;
    // The saved fields, notifying only when one of them changes, so a refresh caused by another
    // row doesn't reset this one's edits
    const saved = createMemo(() => buildForm(props.build), {
        equals: sameForm,
    });
    const [form, setForm] = createSignal<BuildForm>(() => saved());
    const set = (field: keyof BuildForm, value: string) =>
        setForm((current) => ({ ...current, [field]: value }));

    const state = () => buildState(props.build);
    const frozen = () => buildFrozen(props.build, props.releaseState);
    const locked = () => buildLocked(props.build, props.releaseState);
    const changes = () =>
        buildChanges(props.build, form(), {
            multiBuild: props.multiBuild,
            locked: locked(),
        });
    const modified = () => Object.keys(changes()).length > 0;
    // A new key or file name moves the staged file, so a file waits until they're saved
    const pathModified = () => {
        const edit = changes();
        return 'buildKey' in edit || 'fileName' in edit;
    };

    const action = createRequest((run: () => Promise<ReleaseResponse>) =>
        run(),
    );
    const [uploading, setUploading] = createSignal(false);
    const [confirming, setConfirming] = createSignal<Confirming>();
    const busy = () => action.pending() || uploading();

    const inputs: (HTMLInputElement | HTMLTextAreaElement)[] = [];

    async function run(call: () => Promise<ReleaseResponse>) {
        setConfirming(undefined);
        const release = await action.run(call);
        if (release) props.onRelease(release);
    }

    function save() {
        if (busy() || frozen() || !modified()) return;
        const invalid = inputs.find(
            (el) => el.isConnected && !el.checkValidity(),
        );
        if (invalid) {
            invalid.reportValidity();
            return;
        }
        const edit = changes();
        void run(() =>
            patchBuild(props.releaseId, props.build.id, {
                ...edit,
                updatedAt: props.build.updatedAt,
            }),
        );
    }

    function confirm() {
        const which = confirming();
        const { id, updatedAt } = props.build;
        if (which === 'publish') {
            void run(() => publishBuild(props.releaseId, id, updatedAt));
        } else if (which === 'delete') {
            void run(() => deleteBuild(props.releaseId, id, updatedAt));
        }
    }

    const fileBlocked = () => {
        if (frozen()) return 'This build is being deleted.';
        if (props.build.published) {
            return "A published build's file can't be replaced; add a new build instead.";
        }
        if (props.releaseState === 'scheduled') {
            return 'Unschedule the release to replace its files.';
        }
        if (pathModified())
            return 'Save the key and file name before uploading.';
        if (action.pending()) return 'Saving…';
        return undefined;
    };

    return (
        <li class={'build-row'} data-state={state()}>
            <div class={'build-row-header'}>
                <h3>{props.build.label}</h3>
                <span class={'build-state'} data-state={state()}>
                    {BUILD_STATE_NAMES[state()]}
                </span>
                <Show when={props.multiBuild && !props.readOnly}>
                    <div class={'build-order'}>
                        <button
                            type={'button'}
                            class={'button icon'}
                            aria-label={`Move ${props.build.label} up`}
                            disabled={props.first || props.ordering || busy()}
                            onClick={() => props.onMove(-1)}
                        >
                            ↑
                        </button>
                        <button
                            type={'button'}
                            class={'button icon'}
                            aria-label={`Move ${props.build.label} down`}
                            disabled={props.last || props.ordering || busy()}
                            onClick={() => props.onMove(1)}
                        >
                            ↓
                        </button>
                    </div>
                </Show>
            </div>

            <BuildFields
                form={formId()}
                values={form()}
                onInput={set}
                onEnter={save}
                multiBuild={props.multiBuild}
                locked={locked()}
                disabled={frozen() || busy() || props.readOnly === true}
                inputRef={(el) => inputs.push(el)}
            />

            <BuildFile
                releaseId={props.releaseId}
                build={props.build}
                readOnly={props.readOnly}
                blocked={fileBlocked()}
                onRelease={props.onRelease}
                onBusy={setUploading}
            />

            <Show when={props.build.deleteAfter}>
                {(deleteAfter) => (
                    <p class={'field-note'} data-deleted>
                        {`Scheduled for deletion on ${localDateTime(deleteAfter())}.`}
                    </p>
                )}
            </Show>

            <Show when={action.error()}>
                {(cause) => <RefusalMessage error={cause()} />}
            </Show>

            <Show when={!props.readOnly}>
                <Show
                    when={confirming()}
                    fallback={
                        <div class={'build-actions'}>
                            <Show when={!frozen()}>
                                <button
                                    type={'button'}
                                    class={'button'}
                                    disabled={!modified() || busy()}
                                    aria-busy={
                                        action.pending() ? 'true' : undefined
                                    }
                                    onClick={save}
                                >
                                    Save build
                                </button>
                                <Show when={modified()}>
                                    <button
                                        type={'button'}
                                        class={'button cancel'}
                                        disabled={busy()}
                                        onClick={() => setForm(saved())}
                                    >
                                        Reset
                                    </button>
                                </Show>
                            </Show>
                            <Show
                                when={canPublishBuild(
                                    props.build,
                                    props.releaseState,
                                )}
                            >
                                <button
                                    type={'button'}
                                    class={'button publish'}
                                    disabled={
                                        !props.build.uploaded ||
                                        modified() ||
                                        busy()
                                    }
                                    title={
                                        props.build.uploaded
                                            ? undefined
                                            : 'Upload its file first'
                                    }
                                    onClick={() => setConfirming('publish')}
                                >
                                    Publish build
                                </button>
                            </Show>
                            <Show
                                when={props.build.deleteAfter === null}
                                fallback={
                                    <button
                                        type={'button'}
                                        class={'button'}
                                        disabled={
                                            busy() ||
                                            props.releaseState === 'deleting' ||
                                            !canRestoreBuild(props.build, now())
                                        }
                                        onClick={() =>
                                            void run(() =>
                                                restoreBuild(
                                                    props.releaseId,
                                                    props.build.id,
                                                    props.build.updatedAt,
                                                ),
                                            )
                                        }
                                    >
                                        Restore
                                    </button>
                                }
                            >
                                <button
                                    type={'button'}
                                    class={'button danger'}
                                    disabled={busy() || frozen()}
                                    onClick={() => setConfirming('delete')}
                                >
                                    Delete
                                </button>
                            </Show>
                        </div>
                    }
                >
                    {(which) => (
                        <div class={'build-confirm'} role={'group'}>
                            <p>{confirmText(which(), props.build)}</p>
                            <button
                                type={'button'}
                                class={
                                    which() === 'delete'
                                        ? 'button danger'
                                        : 'button publish'
                                }
                                disabled={busy()}
                                onClick={confirm}
                            >
                                {which() === 'delete' ? 'Delete' : 'Publish'}
                            </button>
                            <button
                                type={'button'}
                                class={'button cancel'}
                                onClick={() => setConfirming(undefined)}
                            >
                                Cancel
                            </button>
                        </div>
                    )}
                </Show>
            </Show>
        </li>
    );
}

function confirmText(which: Confirming, build: ReleaseBuild): string {
    if (which === 'publish') {
        return `Publish ${build.label}? Its file is copied to the CDN, and can't be replaced afterwards.`;
    }
    return build.published
        ? `Delete ${build.label}? It's removed in 7 days, and can be restored until then.`
        : `Delete ${build.label} and its file now? This can't be undone.`;
}
