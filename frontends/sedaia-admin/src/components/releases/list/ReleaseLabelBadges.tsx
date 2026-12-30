import type { ReleaseStatusLabel } from '@sedaia/types/api/v2/responses';
import { For } from 'solid-js';
import { LABEL_NAMES } from '~/lib/releases';

/** A release's status labels as badges, in the order the API sends them. */
export default function ReleaseLabelBadges(props: {
    labels: readonly ReleaseStatusLabel[];
}) {
    return (
        <ul class={'release-labels'} aria-label={'Status labels'}>
            <For each={props.labels}>
                {(label) => (
                    <li class={'release-label'} data-label={label}>
                        {LABEL_NAMES[label]}
                    </li>
                )}
            </For>
        </ul>
    );
}
