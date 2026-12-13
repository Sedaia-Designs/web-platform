import type { ReleaseStatusLabel } from '@sedaia/types/api/v2/responses';
import { For, Show } from 'solid-js';
import { LABEL_NAMES } from '~/lib/releases';
import {
    conflictingLabel,
    labelHolder,
    STATUS_LABELS,
    toggleLabel,
} from '~/lib/releases/editor';
import type { ReleaseState, ReleaseSummary } from '~/types';

/**
 * The release editor's status labels, as toggle chips. Turning on an exclusive label another
 * release holds says which release it moves from. Latest and Deprecated can't be on together,
 * so each is held back while the other is on. A draft takes no labels: it gets Latest from the
 * publish dialog.
 */
export default function StatusLabelsFieldset(props: {
    release: Pick<ReleaseSummary, 'id' | 'branchKey'> & {
        state: ReleaseState | undefined;
    };
    labels: readonly ReleaseStatusLabel[];
    /** The labels as saved, so a move shows only for a label being added. */
    saved: readonly ReleaseStatusLabel[];
    /** The project's releases, to find who holds an exclusive label. */
    releases: readonly ReleaseSummary[];
    onChange: (labels: ReleaseStatusLabel[]) => void;
    readOnly: boolean;
}) {
    const draft = () =>
        props.release.state === undefined || props.release.state === 'draft';
    const disabled = () => draft() || props.readOnly;

    /** Who a label turned on here would move from, while it isn't saved on this release. */
    function movesFrom(label: ReleaseStatusLabel) {
        if (!props.labels.includes(label) || props.saved.includes(label)) {
            return undefined;
        }
        return labelHolder(label, props.release, props.releases);
    }

    return (
        <fieldset class={'status-labels'}>
            <legend>Status Labels</legend>
            <div
                class={'label-chips'}
                role={'group'}
                aria-label={'Status labels'}
                aria-describedby={'status-labels-note'}
            >
                <For each={STATUS_LABELS}>
                    {(label) => {
                        const on = () => props.labels.includes(label);
                        const conflict = () =>
                            conflictingLabel(props.labels, label);
                        return (
                            <button
                                type={'button'}
                                class={'label-chip'}
                                data-label={label}
                                aria-pressed={on() ? 'true' : 'false'}
                                disabled={
                                    disabled() ||
                                    (!on() && conflict() !== undefined)
                                }
                                title={
                                    !on() && conflict()
                                        ? `Can't be ${LABEL_NAMES[label]} while ${LABEL_NAMES[conflict()!]}`
                                        : undefined
                                }
                                onClick={() =>
                                    props.onChange(
                                        toggleLabel(props.labels, label, !on()),
                                    )
                                }
                            >
                                {LABEL_NAMES[label]}
                            </button>
                        );
                    }}
                </For>
            </div>
            <ul class={'label-moves'} aria-live={'polite'}>
                <For each={STATUS_LABELS}>
                    {(label) => (
                        <Show when={movesFrom(label)}>
                            {(holder) => (
                                <li>
                                    Moves {LABEL_NAMES[label]} from{' '}
                                    {holder().displayVersion}
                                </li>
                            )}
                        </Show>
                    )}
                </For>
            </ul>
            <p id={'status-labels-note'} class={'field-note'}>
                {draft()
                    ? 'A draft takes no labels. Publishing offers Latest; the rest can be set once it is published or scheduled.'
                    : 'Latest is one per branch and Recommended one per project. Labels are saved with Save.'}
            </p>
        </fieldset>
    );
}
