import { Title } from '@solidjs/meta';
import { createMemo, createSignal, For, Show, useContext } from 'solid-js';
import { listRenders } from '~/api';
import FilterPane from '~/components/renders/list/FilterPane';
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
import { canEditRenders } from '~/lib/dashboard';
import { SessionContext } from '~/lib/session';
import RenderListItem from '~/components/renders/list/RenderListItem';
import SortHeader from '~/components/renders/list/SortHeader';
import { paths } from '~/router';

export default function Renders() {
    const session = useContext(SessionContext);
    const canEdit = () => canEditRenders(session?.session().role);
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
    // Screen readers announce the sorted column from its header cell's aria-sort
    function ariaSort(column: SortColumn) {
        const current = sort();
        if (current?.column !== column) return undefined;
        return current.direction === 'asc' ? 'ascending' : 'descending';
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
        <article class={'page'}>
            <Title>Renders - Sedaia Admin</Title>
            <header class={'page-header'}>
                <hgroup>
                    <h1>Renders</h1>
                    <p>
                        Every render, with its state and where it's published.
                    </p>
                </hgroup>
            </header>
            <div
                class={'catalog'}
                style={{
                    // A length, not fr, so the column animates at an even rate
                    'grid-template-columns': `minmax(0, 1fr) ${hideFilters() ? '0rem' : 'var(--filter-pane-width)'}`,
                }}
            >
                <header class={'list-header'}>
                    <h2>Render List</h2>
                    <div class={'list-actions'}>
                        {/* Users can browse renders but not add them */}
                        <Show when={canEdit()}>
                            <a
                                class={'create-render-button'}
                                href={String(paths.dashboard.renders.create())}
                                aria-label={'Create render'}
                                title={'Create render'}
                            >
                                +
                            </a>
                        </Show>

                        <button
                            class={'openFilterBox'}
                            type={'button'}
                            aria-expanded={hideFilters() ? 'false' : 'true'}
                            aria-controls={'render-filters'}
                            onClick={toggleFilters}
                        >
                            Filters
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
                <div
                    class={'list-container'}
                    role={'table'}
                    aria-label={'Renders'}
                >
                    <div
                        class={'catalog-item render-list-item'}
                        role={'row'}
                        data-header
                    >
                        <div class={'image-container'} role={'columnheader'}>
                            Preview
                        </div>
                        <div
                            class={'title'}
                            role={'columnheader'}
                            aria-sort={ariaSort('name')}
                        >
                            <SortHeader
                                column={'name'}
                                label={'Name'}
                                sort={sort()}
                                onSort={sortBy}
                            />
                        </div>
                        <div class={'tags'} role={'columnheader'}>
                            Tags
                        </div>
                        <div
                            class={'published-date'}
                            role={'columnheader'}
                            aria-sort={ariaSort('published')}
                        >
                            <SortHeader
                                column={'published'}
                                label={'Published'}
                                sort={sort()}
                                onSort={sortBy}
                            />
                        </div>
                        <div
                            class={'updated-date'}
                            role={'columnheader'}
                            aria-sort={ariaSort('updated')}
                        >
                            <SortHeader
                                column={'updated'}
                                label={'Updated'}
                                sort={sort()}
                                onSort={sortBy}
                            />
                        </div>
                        <div class={'flags'} role={'columnheader'}>
                            Flags
                        </div>
                        <div class={'actions'} role={'columnheader'}>
                            Actions
                        </div>
                    </div>

                    <For
                        each={visibleRenders()}
                        fallback={
                            <div class={'catalog-empty'} role={'row'}>
                                <div role={'cell'} aria-colspan={7}>
                                    <h2>No Items Found in selection</h2>
                                </div>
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
