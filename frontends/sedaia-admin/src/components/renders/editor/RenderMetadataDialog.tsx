import { createMemo, Errored, For, Loading, Show } from 'solid-js';
import { errorMessage } from '@sedaia/api';
import { formatTime } from '~/lib/dates';
import type {
    RenderFile,
    RenderResponse,
} from '@sedaia/types/api/v2/responses';
import { getRenderFiles } from '~/api';

type RenderMetadataDialogProps = {
    render: RenderResponse | undefined;
};

export default function RenderMetadataDialog(props: RenderMetadataDialogProps) {
    return (
        <Show when={props.render}>
            {(render) => (
                // A native popover: Escape or a click outside closes it, as does its Close
                // button
                <dialog
                    id={'render-metadata'}
                    popover
                    aria-labelledby={'render-metadata-title'}
                >
                    <h2 id={'render-metadata-title'}>Hidden Metadata</h2>
                    <dl class={'render-details'}>
                        <dt>Slug</dt>
                        <dd>
                            <code>{render().slug}</code>
                        </dd>
                        <dt>Image</dt>
                        <dd>
                            <code>
                                {(render().basePath ?? '') +
                                    render().originalImage}
                            </code>
                        </dd>
                        <dt>Size</dt>
                        <dd>
                            {render().imageWidth} × {render().imageHeight}
                        </dd>
                        <dt>Uploaded</dt>
                        <dd>{formatTime(render().uploadTimestamp)}</dd>
                        <dt>Last changed</dt>
                        <dd>{formatTime(render().updatedAt)}</dd>
                    </dl>
                    <Errored
                        fallback={(cause) => (
                            <p class={'form-error'} role={'alert'}>
                                {errorMessage(cause())}
                            </p>
                        )}
                    >
                        <Loading fallback={<p>Checking the files…</p>}>
                            <RenderFileDetails id={render().id} />
                        </Loading>
                    </Errored>
                    <button
                        type={'button'}
                        class={'button'}
                        popovertarget={'render-metadata'}
                        popovertargetaction={'hide'}
                    >
                        Close
                    </button>
                </dialog>
            )}
        </Show>
    );
}

/** A byte count in the largest unit that keeps it at least 1, e.g. "245 KB" or "12.4 MB". */
function formatBytes(bytes: number): string {
    const units = ['B', 'KB', 'MB', 'GB'];
    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit++;
    }
    const digits = unit === 0 || value >= 100 ? 0 : 1;
    return `${value.toFixed(digits)} ${units[unit]}`;
}

/** A stored file's details on one line, e.g. "1920 × 1080 · WebP · 245 KB · Nov 28, 2026, 10:00 AM". */
function describeStored(stored: NonNullable<RenderFile['stored']>): string {
    const parts: string[] = [];
    if (stored.width !== null && stored.height !== null) {
        parts.push(`${stored.width} × ${stored.height}`);
    }
    if (stored.contentType !== null) {
        parts.push(stored.contentType.replace(/^image\//, '').toUpperCase());
    }
    parts.push(formatBytes(stored.bytes), formatTime(stored.uploaded));
    return parts.join(' · ');
}

/**
 * The hidden metadata's file section: where the render's image, preview and thumbnail are kept,
 * and each one's pixel size, format, size and upload time, or that it's missing. It reads the
 * render's files, so it waits under a `<Loading>` boundary.
 */
function RenderFileDetails(props: { id: string }) {
    const files = createMemo(() => getRenderFiles(props.id));
    const entries = (): [string, RenderFile][] => [
        ['Image', files().image],
        ['Preview', files().preview],
        ['Thumbnail', files().thumbnail],
    ];

    return (
        <section class={'render-files'} aria-labelledby={'render-files-title'}>
            <h3 id={'render-files-title'}>
                Files{' '}
                <span class={'files-location'}>
                    {files().location === 'cdn' ? 'On the CDN' : 'In staging'}
                </span>
            </h3>
            <dl class={'render-details'}>
                {/* Keyed by label, so a refetch updates each row in place */}
                <For each={entries()} keyed={([label]) => label}>
                    {(entry) => (
                        <>
                            <dt>{entry()[0]}</dt>
                            <dd>
                                <code>{entry()[1].key}</code>
                                <br />
                                <Show
                                    when={entry()[1].stored}
                                    fallback={
                                        <span class={'file-missing'}>
                                            Missing
                                        </span>
                                    }
                                >
                                    {(stored) => (
                                        <span>{describeStored(stored())}</span>
                                    )}
                                </Show>
                            </dd>
                        </>
                    )}
                </For>
            </dl>
        </section>
    );
}
