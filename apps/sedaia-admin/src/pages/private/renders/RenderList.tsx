import { Title } from '@solidjs/meta';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { listRenders } from '~/api';
import FilterPane from '~/components/renders/list/FilterPane';
import HistoryGraph from '~/components/renders/list/HistoryGraph';
import {
    countActiveFilters,
    matchesFilters,
    nextSort,
    NO_FILTERS,
    sortRenders,
    type RenderFilters,
    type RenderSort,
    type SortColumn,
} from '~/lib/renders';
import RenderListItem from '~/components/renders/list/RenderListItem';
import SortHeader from '~/components/renders/list/SortHeader';
import { paths } from '~/router';

export default function Renders() {
    const renders = createMemo(() => listRenders());
    const [filters, setFilters] = createSignal<RenderFilters>(NO_FILTERS);
    const activeFilterCount = createMemo(() => countActiveFilters(filters()));
    const knownTags = createMemo(() =>
        [...new Set(renders().flatMap((render) => render.tags))].toSorted(),
    );

    const [sort, setSort] = createSignal<RenderSort>(null);
    function sortBy(column: SortColumn) {
        setSort((current) => nextSort(current, column));
    }

    const visibleRenders = createMemo(() => {
        const active = filters();
        return sortRenders(
            renders().filter((render) => matchesFilters(render, active)),
            sort(),
        );
    });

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
            <Show when={false}>
                <div class={'information'}>
                    <h2>Statistics</h2>
                    <HistoryGraph
                        name={'Renders'}
                        value={42}
                        valueHistory={[12, 18, 9, 24, 30, 22, 35, 28, 42]}
                    />
                </div>
            </Show>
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
                            href={String(paths.dashboard.renders.create())}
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
                    <div class={'render-list-item'} data-header>
                        <div class={'image-container'}>Preview</div>
                        <div class={'title'}>
                            <SortHeader
                                column={'name'}
                                label={'Name'}
                                sort={sort()}
                                onSort={sortBy}
                            />
                        </div>
                        <div class={'tags'}>Tags</div>
                        <div class={'published-date'}>
                            <SortHeader
                                column={'published'}
                                label={'Published'}
                                sort={sort()}
                                onSort={sortBy}
                            />
                        </div>
                        <div class={'updated-date'}>
                            <SortHeader
                                column={'updated'}
                                label={'Updated'}
                                sort={sort()}
                                onSort={sortBy}
                            />
                        </div>
                        <div class={'flags'}>Flags</div>
                        <div class={'actions'}>Actions</div>
                    </div>

                    <For
                        each={visibleRenders()}
                        fallback={
                            <div class={'render-list-empty'}>
                                <h2>No Items Found in selection</h2>
                            </div>
                        }
                    >
                        {(render) => (
                            <RenderListItem data={render} addTag={addTag} />
                        )}
                    </For>
                </div>
            </div>
        </article>
    );
}
