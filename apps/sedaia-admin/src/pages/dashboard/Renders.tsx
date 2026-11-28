import { Title } from '@solidjs/meta';
import { TimeUnit } from '@sedaia/lib';
import { createMemo, createSignal, For, merge, Show } from 'solid-js';
import { listRenders } from '~/api';
import FilterPane from '~/components/renders/filter-pane';
import {
    countActiveFilters,
    matchesFilters,
    NO_FILTERS,
    type RenderFilters,
} from '~/components/renders/render-filters';
import RenderListItem from '~/components/renders/render-list-item';
import {Anchor} from "@sedaia/ui/solid";

export default function Renders() {
    const renders = createMemo(() => listRenders());
    const [filters, setFilters] = createSignal<RenderFilters>(NO_FILTERS);
    const activeFilterCount = createMemo(() => countActiveFilters(filters()));
    const knownTags = createMemo(() =>
        [...new Set(renders().flatMap((render) => render.tags))].toSorted(),
    );

    // Clicking a row's tag filters by it, and opens the pane so the filter can be seen and removed
    function addTag(tag: string) {
        setFilters((current) =>
            current.tags.includes(tag)
                ? current
                : { ...current, tags: [...current.tags, tag] },
        );
        setHideFilters(false);
    }

    const [hideFilters, setHideFilters] = createSignal<boolean>(true);
    function toggleFilters() {
        setHideFilters((state) => !state);
    }

    return (
        <article id={'renderDashboard'}>
            <Title>Renders - Sedaia Admin</Title>
            <div class={'information'}>
                <h2>Statistics</h2>
                <HistoryGraph
                    name={'Renders'}
                    value={42}
                    valueHistory={[12, 18, 9, 24, 30, 22, 35, 28, 42]}
                />
            </div>
            <div
                class={'render-list'}
                style={{
                    // A length, not fr, so the column animates at an even rate
                    'grid-template-columns': `minmax(0, 1fr) ${hideFilters() ? '0rem' : 'var(--filter-pane-width)'}`,
                }}
            >
                <header class={'list-header'}>
                    <h2>Render List</h2>
                    <div class={'list-actions'}>
                        <a
                            class={'create-render-button'}
                            href={'/dashboard/renders/create'}
                        >
                            +
                        </a>

                        <button
                            class={'openFilterBox'}
                            type={'button'}
                            aria-expanded={hideFilters() ? 'false' : 'true'}
                            aria-controls={'render-filters'}
                            onClick={toggleFilters}
                        >
                            Search
                            <Show when={activeFilterCount()}>
                                {(count) => (
                                    <span class={'filter-count'}>
                                        {count()}
                                    </span>
                                )}
                            </Show>
                        </button>
                    </div>
                </header>
                <aside
                    id={'render-filters'}
                    class={'filterBox'}
                    hidden={hideFilters()}
                >
                    <FilterPane
                        filters={filters()}
                        onChange={setFilters}
                        knownTags={knownTags()}
                    />
                </aside>
                <div class={'list-container'}>
                    <div class="render-list-item">
                        <div
                            class={'image-container'}
                            style={{
                                'align-content': 'center',
                                'padding-left': '1rem',
                            }}
                        >
                            Preview
                        </div>
                        <div class={'title'}>Name</div>
                        <div class={'tags'}>Tags</div>
                        <div class={'published-date'}>Published</div>
                        <div class={'updated-date'}>Updated</div>
                        <div class={'actions'}>Actions</div>
                    </div>

                    <For each={renders()}>
                        {(render) => (
                            <Show when={matchesFilters(render, filters())}>
                                <RenderListItem data={render} addTag={addTag} />
                            </Show>
                        )}
                    </For>
                </div>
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
                <polyline
                    points={points()}
                    vector-effect={'non-scaling-stroke'}
                />
            </Show>
        </svg>
    );
}
