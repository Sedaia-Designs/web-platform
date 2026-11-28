import { Title } from '@solidjs/meta';
import { TimeUnit } from '@sedaia/lib';
import { createMemo, For, merge, Show } from 'solid-js';
import RenderCatalog from '~/components/render-catalog-testing.json';
import RenderListItem from '~/components/renders/render-list-item';

export default function Renders() {
    return (
        <article>
            <Title>Renders - Sedaia Admin</Title>
            <div class={'information'}>
                <h2>Statistics</h2>
                <HistoryGraph
                    name={'Renders'}
                    value={42}
                    valueHistory={[12, 18, 9, 24, 30, 22, 35, 28, 42]}
                />
            </div>
            <div class={'render-list'}>
                <For each={RenderCatalog}>
                    {(render) => (
                        <RenderListItem data={render}/>
                    )}
                </For>
            </div>
        </article>
    );
}

type GraphCardOptions = {
    name: string;
    value: number;
    valueHistory: number[];
    timeUnit?: TimeUnit;
};

function HistoryGraph(props: GraphCardOptions) {
    const config = merge({ timeUnit: TimeUnit.HOUR }, props);
    return (
        <div class={'graph-card'}>
            <div class={'heading'}>
                <span>{config.name}</span>
                <i>{config.value}</i>
            </div>
            <Polyline values={config.valueHistory} />
        </div>
    );
}

const VIEW_WIDTH = 100;
const VIEW_HEIGHT = 40;
const PADDING = 2;

function Polyline(props: { values: number[] }) {
    const points = createMemo(() => {
        const values = props.values;
        if (values.length < 2) return '';

        const min = Math.min(...values);
        const max = Math.max(...values);
        const range = max - min || 1;
        const stepX = VIEW_WIDTH / (values.length - 1);
        const usableHeight = VIEW_HEIGHT - PADDING * 2;

        return values
            .map((value, i) => {
                const x = i * stepX;
                const y =
                    PADDING +
                    usableHeight -
                    ((value - min) / range) * usableHeight;
                return `${x.toFixed(2)},${y.toFixed(2)}`;
            })
            .join(' ');
    });

    return (
        <svg
            class={'graph'}
            viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
            preserveAspectRatio={'none'}
            role={'img'}
            aria-label={`Trend of ${props.values.length} values`}
        >
            <Show when={points()}>
                <polyline points={points()} vector-effect={'non-scaling-stroke'} />
            </Show>
        </svg>
    );
}
