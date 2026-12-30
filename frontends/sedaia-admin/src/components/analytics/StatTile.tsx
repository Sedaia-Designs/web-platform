import { createMemo, Show } from 'solid-js';

/**
 * A daily trend as a small line in the de-emphasis colour, its last point in the accent. It
 * repeats what the charts below show, so it is decoration for screen readers.
 */
function Sparkline(props: { values: (number | null)[] }) {
    const points = createMemo(() => {
        const values = props.values;
        const largest = Math.max(1, ...values.map((value) => value ?? 0));
        const step = values.length > 1 ? 100 / (values.length - 1) : 0;
        return values.flatMap((value, index) =>
            value === null
                ? []
                : [{ x: index * step, y: 30 - (value / largest) * 28 - 1 }],
        );
    });

    return (
        <Show when={points().length > 1}>
            <svg
                class={'sparkline'}
                viewBox={'0 0 100 30'}
                preserveAspectRatio={'none'}
                aria-hidden={'true'}
            >
                <polyline
                    points={points()
                        .map((point) => `${point.x},${point.y}`)
                        .join(' ')}
                />
                <circle
                    cx={points().at(-1)!.x}
                    cy={points().at(-1)!.y}
                    r={2.5}
                />
            </svg>
        </Show>
    );
}

/** One headline figure: its label, the value and, optionally, a note and a daily trend. */
export default function StatTile(props: {
    label: string;
    value: string;
    detail?: string;
    trend?: (number | null)[];
}) {
    return (
        <div class={'stat-tile'}>
            <dt>{props.label}</dt>
            <dd>
                <span class={'stat-value'}>{props.value}</span>
                <Show when={props.detail}>
                    {(detail) => <span class={'stat-detail'}>{detail()}</span>}
                </Show>
                <Show when={props.trend}>
                    {(trend) => <Sparkline values={trend()} />}
                </Show>
            </dd>
        </div>
    );
}
