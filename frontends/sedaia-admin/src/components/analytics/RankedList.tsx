import { For, Show } from 'solid-js';

export interface RankedRow {
    /** Unique within the list. */
    key: string;
    name: string;
    /** A second, quieter line under the name, such as the site or host. */
    detail?: string;
    value: number;
    /** Extra text after the value, such as an object count. */
    note?: string;
}

/**
 * A ranked breakdown, largest first: each row's name, a thin bar against the largest row and
 * its value printed beside it, so the figures need no hover to read.
 */
export default function RankedList(props: {
    label: string;
    rows: RankedRow[];
    format: (value: number) => string;
    empty: string;
}) {
    const largest = () => Math.max(0, ...props.rows.map((row) => row.value));

    return (
        <Show
            when={props.rows.length > 0}
            fallback={<p class={'analytics-empty'}>{props.empty}</p>}
        >
            <ol class={'ranked-list'} aria-label={props.label}>
                <For each={props.rows} keyed={(row) => row.key}>
                    {(row) => (
                        <li>
                            <span class={'ranked-name'}>
                                <span title={row().name}>{row().name}</span>
                                <Show when={row().detail}>
                                    {(detail) => (
                                        <small class={'ranked-detail'}>
                                            {detail()}
                                        </small>
                                    )}
                                </Show>
                            </span>
                            <span class={'ranked-track'} aria-hidden={'true'}>
                                <span
                                    class={'ranked-bar'}
                                    style={{
                                        width: `${largest() > 0 ? (row().value / largest()) * 100 : 0}%`,
                                    }}
                                />
                            </span>
                            <span class={'ranked-value'}>
                                {props.format(row().value)}
                                <Show when={row().note}>
                                    {(note) => (
                                        <small class={'ranked-detail'}>
                                            {note()}
                                        </small>
                                    )}
                                </Show>
                            </span>
                        </li>
                    )}
                </For>
            </ol>
        </Show>
    );
}
