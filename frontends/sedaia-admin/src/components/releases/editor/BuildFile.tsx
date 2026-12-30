import { createSignal, createUniqueId, For, onCleanup, Show } from 'solid-js';
import { releaseErrorDetails, releaseErrorMessage } from '~/api';
import { formatBytes } from '~/lib/releases';
import {
    uploadBuildFile,
    type BuildUploadProgress,
} from '~/lib/releases/editor';
import type { ReleaseBuild, ReleaseResponse } from '~/types';
import ProgressBar from '~/components/shared/ProgressBar';

/**
 * A build's file: its verified size and SHA-256, and a drop zone that replaces it. Picking or
 * dropping a file hashes it in a worker, uploads it to the presigned URL and has the API verify
 * it, with a progress bar through each stage and a button to stop.
 */
export default function BuildFile(props: {
    releaseId: string;
    build: ReleaseBuild;
    /** Why the file can't be replaced now, shown in the drop zone's place, or `undefined`. */
    blocked?: string;
    /** Whether the file only shows: no drop zone or upload. */
    readOnly?: boolean;
    /** Called with the release once the upload is verified. */
    onRelease: (release: ReleaseResponse) => void;
    /** Called as an upload starts and ends, so the row can hold its other actions. */
    onBusy?: (busy: boolean) => void;
}) {
    const inputId = `build-file-${createUniqueId()}`;
    const [progress, setProgress] = createSignal<BuildUploadProgress>();
    const [error, setError] = createSignal<unknown>();
    const [dragging, setDragging] = createSignal(false);
    let controller: AbortController | undefined;
    onCleanup(() => controller?.abort(new Error('The upload was stopped.')));

    const busy = () => progress() !== undefined;

    async function upload(file: File) {
        if (busy() || props.blocked !== undefined || props.readOnly) return;
        controller = new AbortController();
        const signal = controller.signal;
        setError(undefined);
        setProgress({
            stage: 'hashing',
            label: 'Hashing the file',
            fraction: 0,
        });
        props.onBusy?.(true);
        try {
            const release = await uploadBuildFile(
                props.releaseId,
                props.build.id,
                file,
                { onProgress: setProgress, signal },
            );
            props.onRelease(release);
        } catch (cause) {
            setError(() => cause);
        } finally {
            controller = undefined;
            setProgress(undefined);
            props.onBusy?.(false);
        }
    }

    function picked(e: Event & { currentTarget: HTMLInputElement }) {
        const file = e.currentTarget.files?.[0];
        // Cleared, so picking the same file again after a failure still fires
        e.currentTarget.value = '';
        if (file) void upload(file);
    }

    function dragOver(e: DragEvent) {
        if (busy() || props.blocked !== undefined) return;
        e.preventDefault();
        setDragging(true);
    }

    function drop(e: DragEvent) {
        e.preventDefault();
        setDragging(false);
        const file = e.dataTransfer?.files[0];
        if (file) void upload(file);
    }

    return (
        <div class={'build-file'}>
            <Show when={props.build.uploaded}>
                <dl class={'build-verified'}>
                    <dt>Size</dt>
                    <dd>
                        {formatBytes(props.build.sizeBytes ?? 0)}{' '}
                        <span class={'bytes'}>
                            ({(props.build.sizeBytes ?? 0).toLocaleString()}{' '}
                            bytes)
                        </span>
                    </dd>
                    <dt>SHA-256</dt>
                    <dd>
                        <code class={'sha256'}>{props.build.sha256}</code>
                    </dd>
                </dl>
            </Show>

            <Show
                when={progress()}
                fallback={
                    <Show
                        when={props.blocked === undefined && !props.readOnly}
                        fallback={
                            <Show when={!props.readOnly}>
                                <p class={'field-note'}>{props.blocked}</p>
                            </Show>
                        }
                    >
                        <label
                            for={inputId}
                            class={{ 'drop-zone': true, dragging: dragging() }}
                            onDragEnter={dragOver}
                            onDragOver={dragOver}
                            onDragLeave={() => setDragging(false)}
                            onDrop={drop}
                        >
                            {props.build.uploaded
                                ? 'Drop a file here to replace it, or click to choose one'
                                : 'Drop the file here, or click to choose one'}
                        </label>
                        <input
                            id={inputId}
                            type={'file'}
                            hidden
                            // Not part of the release form, which the row's fields stay out of
                            form={`build-${props.build.id}`}
                            onChange={picked}
                        />
                    </Show>
                }
            >
                {(current) => (
                    <div class={'build-progress'}>
                        <ProgressBar
                            id={`${inputId}-progress`}
                            progress={current()}
                            active={current().stage !== 'uploading'}
                        />
                        <button
                            type={'button'}
                            class={'button cancel'}
                            onClick={() =>
                                controller?.abort(
                                    new Error('The upload was stopped.'),
                                )
                            }
                        >
                            Stop
                        </button>
                    </div>
                )}
            </Show>

            <Show when={error()}>
                {(cause) => <RefusalMessage error={cause()} />}
            </Show>
        </div>
    );
}

/** A refused build call's message, with the details its body carries. */
export function RefusalMessage(props: { error: unknown }) {
    return (
        <div class={'form-error'} role={'alert'}>
            <p>{releaseErrorMessage(props.error)}</p>
            <Show when={releaseErrorDetails(props.error).length > 0}>
                <ul>
                    <For each={releaseErrorDetails(props.error)}>
                        {(line) => <li>{line}</li>}
                    </For>
                </ul>
            </Show>
        </div>
    );
}
